import kilnWords from "../kiln/pages/About.json";

export default function About() {
  return (
    <main>
      <h1 data-kiln-source="src/kiln/pages/About.json#/h1">{kilnWords.h1}</h1>
      <p className="lead" data-kiln-source="src/kiln/pages/About.json#/p">{kilnWords.p}</p>
    </main>
  );
}
