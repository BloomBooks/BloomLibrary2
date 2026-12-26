import React, { useEffect, useState } from "react";
import { getReviewApiUrl } from "../connection/ApiConnection";
import { DataSource, getDataSource } from "../connection/DataSource";
import { useGetLinkedBook } from "../connection/LibraryQueryHooks";
import {
    useGetLoggedInUser,
    useGetUserIsModerator,
} from "../connection/LoggedInUser";
import { ParseConnection } from "../data-layer/implementations/parseserver/ParseConnection";
import { Book } from "../model/Book";

/**
 * Tells bloom-player who is signed in, so that they can comment on the pages of the book in it.
 * bloom-player has the rest: the button, the panel, and the requests to the server. Its README
 * describes the messages, in "Letting people comment on a book".
 */
export function useReviewLogin(
    openedBook: Book | undefined | null,
    playerIframe: React.RefObject<HTMLIFrameElement>
): void {
    const user = useGetLoggedInUser();
    const isModerator = useGetUserIsModerator();

    // What the player asks each time it opens a book. A link in a book can take the reader to
    // another one without this page knowing.
    const [request, setRequest] = useState<{
        bookInstanceId: string;
        bookUrl: string;
    }>();
    useEffect(() => {
        const onMessage = (event: MessageEvent) => {
            if (
                event.source === playerIframe.current?.contentWindow &&
                typeof event.data === "string" &&
                event.data.includes('"requestReviewLogin"')
            )
                setRequest(JSON.parse(event.data));
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [playerIframe]);

    // Our service worker answers for these addresses (book-navigation-interceptor-sw.js). When
    // several people have uploaded the book, it need not be the upload that this page opened.
    const isLinked = !!request?.bookUrl?.includes("/book/");
    const linkedBook = useGetLinkedBook(
        user && isLinked ? request?.bookInstanceId : undefined
    );
    const book = isLinked ? linkedBook : openedBook;
    const email =
        book &&
        user &&
        mayReview({ username: user.username, moderator: isModerator }, book)
            ? user.email
            : undefined;
    const bookId = book?.id;

    useEffect(() => {
        if (!request) return;
        const login = email && {
            sessionToken: ParseConnection.getConnection().headers[
                "X-Parse-Session-Token"
            ],
            email,
            parseEnvironment:
                getDataSource() === DataSource.Dev ? "dev" : "prod",
            bookInstanceId: request.bookInstanceId,
            bookId,
            apiUrl: getReviewApiUrl(),
        };
        // The site serves the player itself. Naming our origin keeps the token from any other page.
        playerIframe.current?.contentWindow?.postMessage(
            JSON.stringify({ messageType: "reviewLogin", ...login }),
            window.location.origin
        );
    }, [playerIframe, request, email, bookId]);
}

/**
 * Who may read and write comments on a book: on a draft, anyone who is signed in; on any other
 * book, its uploader and staff. The server enforces the same rule (mayReview in the reviewComments
 * function); this one saves asking it about every book that every signed-in visitor reads.
 */
export function mayReview(
    user: { username: string; moderator?: boolean },
    book: { draft: boolean; uploader?: { username: string } }
): boolean {
    return (
        book.draft ||
        !!user.moderator ||
        book.uploader?.username === user.username
    );
}
