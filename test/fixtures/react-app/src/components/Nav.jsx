import kilnWords from "../kiln/components/Nav.json";

export default function Nav({ base, go }) {
  return (
    <header className="nav">
      <strong data-kiln-source="src/kiln/components/Nav.json#/strong">{kilnWords.strong}</strong>
      <a href={base} onClick={go(base)} data-kiln-source="src/kiln/components/Nav.json#/a">{kilnWords.a}</a>
      <a href={`${base}about`} onClick={go(`${base}about`)} data-kiln-source="src/kiln/components/Nav.json#/a_2">{kilnWords.a_2}</a>
    </header>
  );
}
