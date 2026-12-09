import { codeSplit } from "../codeSplit";

export interface IReadBookPageProps {
    id: string;
}

export const ReadBookPageCodeSplit = codeSplit<IReadBookPageProps>(
    () => import(/* webpackChunkName: "readBookPage" */ "./ReadBookPage"),
    <div>Loading Book...</div>
);
