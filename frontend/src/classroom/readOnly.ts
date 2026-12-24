import { createContext, useContext } from "react";

/** A turma à vista está arquivada: as telas escondem o que o servidor recusaria. */
export const ReadOnly = createContext(false);

export const useReadOnly = () => useContext(ReadOnly);
