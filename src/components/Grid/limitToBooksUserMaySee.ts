import { BooleanOptions, IFilter } from "../../IFilter";
import { User } from "../../connection/LoggedInUser";

// Every book this user uploaded, drafts and out-of-circulation ones included. Matches by uploader
// objectId (an indexed pointer lookup) rather than `search: uploader:<email>`, which is an
// unindexed regex $inQuery over the whole _User table and times out (500) on large data (BL-16563).
export function booksUploadedBy(userObjectId: string): IFilter {
    return {
        uploaderObjectId: userObjectId,
        draft: BooleanOptions.All,
        inCirculation: BooleanOptions.All,
    };
}

// Only moderators or uploaders can see draft (or out-of-circulation) books (BL-12973).
// Changes f's own fields only: the grid builds f anew on every render, but the arrays inside it
// can belong to a collection's filter, which every render shares.
export function limitToBooksUserMaySee(f: IFilter, user: User | undefined) {
    if (!user) {
        // if we don't know who the user is, we assume they are not a moderator
        f.draft = BooleanOptions.No;
        f.inCirculation = BooleanOptions.Yes;
    } else if (!user.moderator) {
        // if the user is not a moderator, allow draft (or out-of-circulation)
        // books only if they are the uploader
        const booksUserMaySee: IFilter[] = [
            {
                draft: BooleanOptions.No,
                inCirculation: BooleanOptions.Yes,
            },
            booksUploadedBy(user.objectId),
        ];
        // A filter that is already "any of these" (a collection's) keeps its choices, each one
        // limited to the books this user may see.
        f.anyOfThese = f.anyOfThese
            ? ([] as IFilter[]).concat(
                  ...f.anyOfThese.map((choice) =>
                      booksUserMaySee.map((limit) => ({ ...choice, ...limit }))
                  )
              )
            : booksUserMaySee;
    }
}
