import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { SearchScreen } from './components/SearchScreen.tsx';
import { FicheScreen } from './components/FicheScreen.tsx';
import { RemiseScreen } from './components/RemiseScreen.tsx';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<SearchScreen />} />
        <Route path="/recherche" element={<SearchScreen />} />
        <Route path="/fiche" element={<FicheScreen />} />
        <Route path="/remise" element={<RemiseScreen />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
