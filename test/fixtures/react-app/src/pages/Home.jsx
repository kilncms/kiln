import { useEffect, useState } from 'react';
import Ask from '../components/Ask.jsx';
import Parts from '../components/Parts.jsx';
import Questions from '../components/Questions.jsx';
import loaf from '../assets/loaf.png';
import kilnWords from "../kiln/pages/Home.json";

const breads = [
  { price: 7, name: kilnWords.breads[0].name, about: kilnWords.breads[0].about },
  { price: 9, name: kilnWords.breads[1].name, about: kilnWords.breads[1].about },
  { price: 5, name: kilnWords.breads[2].name, about: kilnWords.breads[2].about },
];
const photos = [
  { photo: kilnWords.photos[0].photo.src, name: kilnWords.photos[0].name, to: kilnWords.photos[0].to.href },
  { photo: kilnWords.photos[1].photo.src, name: kilnWords.photos[1].name, to: kilnWords.photos[1].to.href },
];
const days = [
  { day: kilnWords.days[0].day, hours: kilnWords.days[0].hours },
  { day: kilnWords.days[1].day, hours: kilnWords.days[1].hours },
];

export default function Home() {
  const [day, setDay] = useState(0);
  const [baked, setBaked] = useState(0);
  const [round, setRound] = useState(0);
  // The check draws the page again on purpose: `again` with everything the same, `anew` with new elements.
  useEffect(() => { window.__app = { again: () => setBaked(n => n + 1), anew: () => setRound(n => n + 1) }; }, []);
  return (
    <main key={round}>
      <div className="hero">
        <img className="cover" src={kilnWords.img.src || loaf} alt={kilnWords.img.alt} data-kiln-attrs="src/kiln/pages/Home.json#src=/img/src alt=/img/alt" />
        <div className="shade-over" />
        <p className="over"><a href={kilnWords.linkTo.href} data-kiln-source="src/kiln/pages/Home.json#/a" data-kiln-attrs="src/kiln/pages/Home.json#href=/linkTo/href">{kilnWords.a}</a></p>
      </div>
      <h1 className={baked % 2 ? 'title odd' : 'title'} data-kiln-source="src/kiln/pages/Home.json#/h1">{kilnWords.h1}</h1>
      <p className="lead" data-kiln-source="src/kiln/pages/Home.json#/p">{kilnWords.p}</p>
      <button className="order" onClick={() => setBaked(baked + 1)} data-kiln-source="src/kiln/pages/Home.json#/button">{kilnWords.button}</button>
      <p className="count">{baked} ordered</p>
      <ul className="breads">
        {breads.map((bread, i) => (
          <li key={i}>
            <h3 data-kiln-source={`src/kiln/pages/Home.json#/breads/${i}/name`}>{bread.name}</h3>
            <p data-kiln-source={`src/kiln/pages/Home.json#/breads/${i}/about`}>{bread.about}</p>
            <span>${bread.price}</span>
          </li>
        ))}
      </ul>
      <ul className="photos">
        {photos.map((p, i) => (
          <li key={i}>
            <a href={p.to} data-kiln-attrs={`src/kiln/pages/Home.json#href=/photos/${i}/to/href`}>
              <img src={p.photo} alt={kilnWords.img_2.alt} width="160" height="120" data-kiln-attrs={`src/kiln/pages/Home.json#src=/photos/${i}/photo/src alt=/img_2/alt`} />
              <strong data-kiln-source={`src/kiln/pages/Home.json#/photos/${i}/name`}>{p.name}</strong>
            </a>
          </li>
        ))}
      </ul>
      <div className="days" role="tablist">
        {days.map((d, i) => (
          <button key={i} role="tab" aria-selected={i === day} className={i === day ? 'day on' : 'day'} onMouseDown={() => setDay(i)} data-kiln-source={`src/kiln/pages/Home.json#/days/${i}/day`}>{d.day}</button>
        ))}
      </div>
      <p className="hours" role="tabpanel" data-kiln-source={`src/kiln/pages/Home.json#/days/${day}/hours`}>{days[day].hours}</p>
      <Questions />
      <Ask />
      <Parts />
      <p className="follow">
        <a className="icon" href={kilnWords.linkTo_2.href} aria-label="Instagram" data-kiln-attrs="src/kiln/pages/Home.json#href=/linkTo_2/href"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /></svg></a>
      </p>
    </main>
  );
}
