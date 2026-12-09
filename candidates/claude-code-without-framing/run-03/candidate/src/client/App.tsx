import { Route, Routes, useLocation } from "react-router";
import { FicheScreen } from "./screens/Fiche";
import { RemiseScreen } from "./screens/Remise";
import { SearchScreen } from "./screens/Search";

/**
 * Mêmes adresses que l'application actuelle. Chaque navigation remonte
 * l'écran (clé `location.key`) : comme un chargement de page, il relit les
 * données et reprend le focus initial.
 */
export function App() {
  const location = useLocation();
  return (
    <Routes>
      <Route path="/" element={<SearchScreen key={location.key} searched={false} />} />
      <Route path="/index.jsp" element={<SearchScreen key={location.key} searched={false} />} />
      <Route path="/recherche.do" element={<SearchScreen key={location.key} searched={false} />} />
      <Route path="/rechercher.do" element={<SearchScreen key={location.key} searched />} />
      <Route path="/fiche.do" element={<FicheScreen key={location.key} />} />
      <Route path="/remise.do" element={<RemiseScreen key={location.key} />} />
      <Route path="*" element={<p>Page introuvable.</p>} />
    </Routes>
  );
}
