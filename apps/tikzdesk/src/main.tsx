import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setActiveEditorPlatform } from "@tikz-editor/app/platform/current";
import { withServerFiles } from "./files";
import { createBrowserPlatformAdapter } from "../../web/src/platform/browser-platform";

const platform = createBrowserPlatformAdapter();
if (platform.window) platform.window.setDocumentState = () => { /* the tab keeps the name in index.html */ };
if (platform.files) platform.files = withServerFiles(platform.files);
setActiveEditorPlatform(platform);
// Order matters: the store reads the platform while loading, and the editor's panels import each other in a circle that only resolves from its own entry.
const { App } = await import("@tikz-editor/app");
const { Desk } = await import("./Desk");
await import("./tikzdesk.css");
const root = document.getElementById("root");
if (!root) throw new Error("Missing app root element");
createRoot(root).render(<StrictMode><App shell={Desk} /></StrictMode>);
