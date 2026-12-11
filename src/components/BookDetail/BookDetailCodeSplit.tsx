import { codeSplit } from "../../codeSplit";

export interface IBookDetailProps {
    id: string;
}

export const BookDetailCodeSplit = codeSplit<IBookDetailProps>(
    () => import(/* webpackChunkName: "bookDetail" */ "./BookDetail"),
    <div>Loading book information...</div>
);
