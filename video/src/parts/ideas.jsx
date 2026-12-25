import { createContext, useContext } from "react";

// The two ideas of the video, by their id: label, sign and colour.
export const Ideas = createContext(null);
export const useIdeas = () => useContext(Ideas);
