import React, { useCallback, useEffect } from "react";
import { getReviewApiUrl } from "../connection/ApiConnection";
import { DataSource, getDataSource } from "../connection/DataSource";
import {
    useGetLoggedInUser,
    useGetUserIsModerator,
} from "../connection/LoggedInUser";
import { getConnection } from "../connection/ParseServerConnection";
import { Book } from "../model/Book";

/**
 * Tells bloom-player who is signed in, so that they can comment on the pages of the book in it.
 * bloom-player has the rest: the button, the panel, and the requests to the server. Its README
 * describes the messages, in "Letting people comment on a book".
 */
export function useReviewLogin(
    book: Book | undefined | null,
    playerIframe: React.RefObject<HTMLIFrameElement>
): void {
    const user = useGetLoggedInUser();
    const isModerator = useGetUserIsModerator();
    const email =
        book &&
        user &&
        mayReview({ username: user.username, moderator: isModerator }, book)
            ? user.email
            : undefined;
    const bookId = book?.id;
    const bookInstanceId = book?.bookInstanceId;

    const sendLogin = useCallback(() => {
        const login = email && {
            sessionToken: getConnection().headers["X-Parse-Session-Token"],
            email,
            parseEnvironment:
                getDataSource() === DataSource.Dev ? "dev" : "prod",
            bookId,
            bookInstanceId,
            apiUrl: getReviewApiUrl(),
        };
        // The site serves the player itself. Naming our origin keeps the token from any other page.
        playerIframe.current?.contentWindow?.postMessage(
            JSON.stringify({ messageType: "reviewLogin", ...login }),
            window.location.origin
        );
    }, [playerIframe, email, bookId, bookInstanceId]);

    useEffect(() => {
        sendLogin();
        // The player asks when it has started, before which it hears nothing.
        const onMessage = (event: MessageEvent) => {
            if (
                event.source === playerIframe.current?.contentWindow &&
                typeof event.data === "string" &&
                event.data.includes('"requestReviewLogin"')
            )
                sendLogin();
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [playerIframe, sendLogin]);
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
