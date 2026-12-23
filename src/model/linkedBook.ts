/**
 * The Parse query for the book that opens when a link in another book is followed. Different people
 * can upload the same book, with the same bookInstanceId, so whatever needs to know which of them is
 * showing must ask with this same query.
 */
export function getLinkedBookQuery(bookInstanceId: string, keys: string) {
    // enhance: better handling of cases where multiple books have the same bookInstanceId
    return {
        where: JSON.stringify({
            bookInstanceId,
            harvestState: "Done",
            inCirculation: true,
        }),
        order: "createdAt",
        limit: "1",
        keys,
    };
}
