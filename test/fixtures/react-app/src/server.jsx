import { renderToString } from 'react-dom/server';
import App from './App.jsx';

export const draw = (path) => renderToString(<App path={path} />);
