import { codeSplit } from "../../codeSplit";

export interface ICollectionStatsPageProps {
    collectionName: string;
    filters: string[];
    screen?: string;
}

export const CollectionStatsPageCodeSplit = codeSplit<ICollectionStatsPageProps>(
    () =>
        import(
            /* webpackChunkName: "collectionStatsPage" */ "./CollectionStatsPage"
        ),
    <div>Loading stats...</div>
);
