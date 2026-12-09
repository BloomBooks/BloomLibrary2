import { codeSplit } from "../codeSplit";

export const FooterCodeSplit = codeSplit(
    () => import(/* webpackChunkName: "footer" */ "./Footer")
);
