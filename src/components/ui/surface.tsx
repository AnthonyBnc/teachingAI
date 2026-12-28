"use client";
import { createContext, useContext } from "react";

/**
 * Class that recolours the shared controls for the page they're on ("" = the dark class app,
 * "fxa-light" = the light FelixAI pages, see felix.css). Menus and tooltips are drawn outside the
 * page's own element, so they take it from here.
 */
export const Surface = createContext("");
export const useSurface = () => useContext(Surface);
