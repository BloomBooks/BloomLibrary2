import React from "react";
import { codeSplit } from "../../codeSplit";

export interface IUserMenuProps extends React.HTMLProps<HTMLDivElement> {
    buttonHeight: string;
}

export const UserMenuCodeSplit = codeSplit<IUserMenuProps>(
    () => import(/* webpackChunkName: "userMenu" */ "./UserMenu")
);
