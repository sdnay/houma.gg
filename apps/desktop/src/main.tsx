import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { App } from "./App";
import { OverlayApp } from "./OverlayApp";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Desktop root element is missing");
const parameters = new URLSearchParams(window.location.search);
const nativeWindowLabel = "__TAURI_INTERNALS__" in window ? getCurrentWindow().label : null;
const overlay = nativeWindowLabel === "overlay" || (!nativeWindowLabel && parameters.get("mode") === "overlay");
const preview = !nativeWindowLabel && parameters.get("preview") === "1";
document.documentElement.classList.toggle("overlay-document", overlay);
createRoot(root).render(<StrictMode>{overlay ? <OverlayApp initialPreview={preview} /> : <App />}</StrictMode>);
