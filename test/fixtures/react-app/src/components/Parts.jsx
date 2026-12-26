import { useState } from 'react';
import { Key } from './Key.jsx';
import { FoldContent, FoldTrigger } from './Fold.jsx';
import kilnWords from "../kiln/components/Parts.json";

const Loaf = () => <svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" /></svg>;

/** Words with a colored word, a number or a picture among them. */
export default function Parts() {
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <section className="parts">
      <h2 data-kiln-pieces="src/kiln/components/Parts.json#/h2?at=0,2">{kilnWords.h2[0]}<em data-kiln-source="src/kiln/components/Parts.json#/em">{kilnWords.em}</em>{kilnWords.h2[1]}</h2>
      <p className="week" data-kiln-pieces="src/kiln/components/Parts.json#/p?at=1,3">{more && <b data-kiln-source="src/kiln/components/Parts.json#/b">{kilnWords.b}</b>}{kilnWords.p[0]}{more ? 7 : 6}{kilnWords.p[1]}</p>
      <Key onClick={() => setMore(!more)} data-kiln-pieces="src/kiln/components/Parts.json#/key?at=1"><Loaf />{kilnWords.key[0]}</Key>
      <FoldTrigger open={open} onClick={() => setOpen(!open)} data-kiln-inside="src/kiln/components/Parts.json#/foldTrigger">{kilnWords.foldTrigger}</FoldTrigger>
      {more ? <FoldContent open={open}>{new Date(0).getUTCFullYear()}</FoldContent> : <FoldContent open={open} data-kiln-inside="src/kiln/components/Parts.json#/foldContent">{kilnWords.foldContent}</FoldContent>}
    </section>
  );
}
