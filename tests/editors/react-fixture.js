import React from "react";
import { createRoot } from "react-dom/client";

function Composer() {
  const [revision, setRevision] = React.useState(0);
  return React.createElement("textarea", {
    key: revision,
    autoFocus: true,
    defaultValue: "Draft",
    onKeyDown(event) {
      if (event.key === "F8") setRevision(value => value + 1);
    },
  });
}
createRoot(document.querySelector("main")).render(React.createElement(Composer));
