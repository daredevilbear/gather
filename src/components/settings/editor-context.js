import { createContext } from "react";

export const PersonalEditorContext = createContext(false);
export const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
