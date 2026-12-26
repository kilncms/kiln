import { useState } from 'react';
import kilnWords from "../kiln/components/Questions.json";

const questions = [
  { q: kilnWords.questions[0].q, a: kilnWords.questions[0].a },
  { q: kilnWords.questions[1].q, a: kilnWords.questions[1].a },
];

export default function Questions() {
  const [open, setOpen] = useState(-1);
  return (
    <section>
      <h2 data-kiln-source="src/kiln/components/Questions.json#/h2">{kilnWords.h2}</h2>
      {questions.map((item, i) => (
        <div key={i} className="question">
          <button aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
            <span data-kiln-source={`src/kiln/components/Questions.json#/questions/${i}/q`}>{item.q}</span>
            <i aria-hidden="true">{open === i ? '−' : '+'}</i>
          </button>
          {open === i && <p data-kiln-source={`src/kiln/components/Questions.json#/questions/${i}/a`}>{item.a}</p>}
        </div>
      ))}
    </section>
  );
}
