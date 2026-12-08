import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { usePlace } from "./router";
import { ErrorScreen } from "./screens/ErrorScreen";
import { FicheScreen } from "./screens/FicheScreen";
import { RemiseScreen } from "./screens/RemiseScreen";
import { SearchScreen } from "./screens/SearchScreen";

function App() {
  const place = usePlace();
  const query = useMemo(() => new URLSearchParams(place.search), [place.id]); 
  const number = query.get("number") ?? "";

  // Chaque navigation recharge l'écran (état et focus repartent de zéro), comme une page serveur.
  switch (place.pathname) {
    case "/":
    case "/index.jsp":
    case "/recherche.do":
      return <SearchScreen key={place.id} query={null} />;
    case "/rechercher.do":
      return <SearchScreen key={place.id} query={query} />;
    case "/fiche.do":
      return <FicheScreen key={place.id} number={number} />;
    case "/remise.do":
      return <RemiseScreen key={place.id} number={number} />;
    default:
      return <ErrorScreen status={404} />;
  }
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
