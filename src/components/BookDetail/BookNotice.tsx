import { css } from "@emotion/react";

import React from "react";
import { commonUI } from "../../theme";

import { Paper } from "@material-ui/core";

export const BookNotice: React.FunctionComponent<{}> = (props) => {
    return (
        <Paper
            data-testid="book-notice"
            css={css`
                padding: 10px;
                display: flex;
                flex-direction: row;
                color: ${commonUI.colors.bloomRed};
                background-color: white;
                margin-top: 10px;
            `}
            {...props}
        >
            {props.children}
        </Paper>
    );
};
