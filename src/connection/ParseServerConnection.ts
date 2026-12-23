import axios from "axios";
import { LoggedInUser, User } from "./LoggedInUser";
import * as Sentry from "@sentry/browser";
import { informEditorOfSuccessfulLogin, isForEditor } from "../editor";
import { DataSource, getDataSource } from "./DataSource";
import {
    createParseConnection,
    IParseConnection,
} from "./ParseConnectionConfig";

// This file exports a function getConnection(), which returns the headers
// needed to talk to our Parse Server backend db.
// It keeps track of whether we're working with dev/staging or production or
// (via a one-line code change) a local database, and also stores and returns
// the token we get from parse-server when authorized as a particular user.
const connectionsByDataSource: Record<DataSource, IParseConnection> = {
    [DataSource.Prod]: createParseConnection(DataSource.Prod),
    [DataSource.Dev]: createParseConnection(DataSource.Dev),
    [DataSource.Local]: createParseConnection(DataSource.Local),
};

export function getConnection(): IParseConnection {
    const result = connectionsByDataSource[getDataSource()];

    // The browser will not allow us to provide this key here if we're running on
    // Bloom Reader, which intercepts web requests in order to enable zipping data
    // (and possibly eventually to do extra caching, provide local versions of
    // some resources, etc.). However, it does not work with this mechanism
    // to provide the parse application id here. Not only does it not get through
    // to the parse server, even though BR attempts to pass on all headers,
    // but also, some "pre-flight" check fails, the WebView decides the request
    // is invalid, and it ignores the result. The only workaround I've found is
    // to have BR insert a marker into the user agent, and if this is found, we
    // suppress sending the parse application id. (The reader supplies it for the
    // real query to parse.)
    // Note: we'll probably have the same problem with X-Parse-Session-Token, if
    // we ever do anything embedded in BR that needs it.
    if (window.navigator.userAgent.indexOf("sil-bloom") >= 0) {
        delete result.headers["X-Parse-Application-Id"];
    }

    return result;
}

// This should only be called when there is a current user logged in.
// It attempts to retrieve a role with name moderator and this user as
// one of its users. If it gets one, this establishes that this user
// belongs to the moderator role, and that is recorded in the object.
function checkIfUserIsModerator() {
    LoggedInUser.current!.moderator = false; // default, unless we can verify otherwise
    const connection = getConnection();
    const userId = LoggedInUser.current!.objectId;
    axios
        .get(`${connection.url}roles`, {
            headers: connection.headers,
            params: {
                where: {
                    name: "moderator",
                    users: {
                        __type: "Pointer",
                        className: "_User",
                        objectId: userId,
                    },
                },
            },
        })
        .then((result) => {
            if (result.data.results.length > 0) {
                LoggedInUser.current!.moderator = true;
                /*
                was trying to get mobx / useGetLoggedInUser to cause a refresh once this is known
                const copy = LoggedInUser.current!;
                copy.moderator = true;
                LoggedInUser.current = copy;
                */
            }
        });
}

export async function connectParseServer(
    jwtToken: string,
    emailAddress: string,
    // The Google/Firebase profile picture, or null when unavailable (e.g. email-password login).
    // We only pass it through to the editor login POST; Parse itself doesn't use it.
    photoUrl?: string | null
) {
    return new Promise<any>((resolve, reject) => {
        const connection = getConnection();
        // If someone is already logged in (e.g. logging in again without reloading the page),
        // we must not send their session token. Parse-server would then treat the POST to users
        // as the current user re-linking their authData and return no new sessionToken,
        // so the login would fail (BL-17000). We use our own copy of the headers rather than
        // clearing the shared ones, so that if another login finishes while this one is in
        // progress, its new session token can't leak into this one's requests.
        const loginHeaders = { ...connection.headers };
        delete loginHeaders["X-Parse-Session-Token"];
        // Run a cloud code function (bloomLink) which,
        // if this is a new Firebase user with the email of a known parse server user, will link them.
        // It will do nothing if
        // - we have an existing parse server user with authData
        //   - in this case, the POST to users will log them in
        // - we have no existing parse server user
        //   - in this case, the POST to users will create the parse server user and link to the Firebase user
        axios
            .post(
                `${connection.url}functions/bloomLink`,
                {
                    token: jwtToken,
                    id: emailAddress,
                },

                {
                    headers: loginHeaders,
                }
            )
            .then(() => {
                // Now we can log in (or create a new parse server user if needed)
                axios
                    .post(
                        `${connection.url}users`,
                        {
                            authData: {
                                bloom: { token: jwtToken, id: emailAddress },
                            },
                            username: emailAddress,
                            // Parse requires an `email` field when creating a new _User.
                            email: emailAddress,
                        },

                        {
                            headers: loginHeaders,
                        }
                    )
                    .then((usersResult) => {
                        // When this POST creates the user (201), parse-server's reply leaves out the
                        // fields we sent, including email and username, so fall back to the verified
                        // Firebase email, which is what we sent for both (BL-17000).
                        const userData = {
                            ...usersResult.data,
                            email: usersResult.data.email || emailAddress,
                            username: usersResult.data.username || emailAddress,
                        };
                        // We require BOTH a session token and an email.
                        // We were sending posts to Bloom with a missing email value in the payload,
                        // which caused Bloom's `/bloom/api/external/login` handler to throw a runtime exception. See BL-14503.
                        // I don't see any reason to pretend a non-editor login was successful if email
                        // is missing, either. And it simplifies the code to just check up front.
                        if (userData.sessionToken && userData.email) {
                            // Setting LoggedInUser.current at once runs whatever watches it, and
                            // that may use the session token, so the token comes first.
                            connection.headers["X-Parse-Session-Token"] =
                                userData.sessionToken;
                            LoggedInUser.current = new User(userData);

                            if (isForEditor()) {
                                informEditorOfSuccessfulLogin(
                                    userData,
                                    photoUrl
                                );
                            }

                            resolve(userData);
                            checkIfUserIsModerator();
                        } else {
                            failedToLoginInToParseServer();
                            // Reject the Promise returned by `connectParseServer()`.
                            // This lets callers stop the login flow (for example, `firebase.ts` catches this and
                            // signs the user out of Firebase) rather than silently continuing.
                            reject(
                                new Error(
                                    "Missing sessionToken or email in usersResult.data"
                                )
                            );
                        }
                    })
                    .catch((err) => {
                        failedToLoginInToParseServer();
                        reject(err);
                    });
            })
            .catch((err) => {
                console.log(
                    "The `Bloom Link` call failed:" + JSON.stringify(err)
                );
                failedToLoginInToParseServer();
                reject(err);
            });
    });
}
function failedToLoginInToParseServer() {
    Sentry.captureException(
        new Error(
            "Login to parse server failed after successful firebase login"
        )
    );
    alert(
        "Oops, something went wrong when trying to log you into our database."
    );
}
// Remove the parse session header when the user logs out.
// This is probably redundant since currently the logout process reloads the whole page.
// Leaving it just in case that changes.
export function logout() {
    const connection = getConnection();
    axios
        .post(`${connection.url}logout`, null, {
            headers: connection.headers,
        })
        .then((response) => {
            console.log("ParseServer logged out.");
        })
        .catch((error) => console.error("While logging out, got" + error))
        .finally(() => {
            delete connection.headers["X-Parse-Session-Token"];
            LoggedInUser.current = undefined;
        });
}

export async function sendConcernEmail(
    fromAddress: string,
    content: string,
    bookId: string
) {
    const connection = getConnection();
    // Run a cloud code function (sendConcernEmail) which sends an email to process.env.EMAIL_REPORT_BOOK_RECIPIENT as defined on the server.
    // Currently, that is concerns@bloomlibrary.org for prod and bloom-team@lsdev.flowdock.com for dev.
    return axios.post(
        `${connection.url}functions/sendConcernEmail`,
        {
            fromAddress,
            content,
            bookId,
        },

        {
            headers: connection.headers,
        }
    );
}
