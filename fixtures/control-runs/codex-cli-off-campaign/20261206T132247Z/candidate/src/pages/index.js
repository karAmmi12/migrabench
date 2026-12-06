const root = document.getElementById('root');
if (root) {
  const div = document.createElement('div');
  div.className = 'page-container';
  
  const header = document.createElement('header');
  header.className = 'app-header';
  header.innerHTML = '<h1>Gestion des Dossiers</h1>';
  root.appendChild(header);
  
  const main = document.createElement('main');
  main.className = 'main-section';
  
  const label = document.createElement('label');
  label.htmlFor = 'search-input';
  label.textContent = 'Recherche: ';
  
  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.id = 'search-input';
  searchInput.placeholder = 'Rechercher par numéro de dossier...';
  
  const table = document.createElement('table');
  table.className = 'dossier-table';
  table.innerHTML = '<thead><tr><th>N°</th><th>Titre</th><th>Date de création</th><th>Responsable</th><th>Statut</th></tr></thead><tbody></tbody>';
  
  const footer = document.createElement('footer');
  footer.className = 'nav-footer';
  footer.innerHTML = '<button onClick={() => window.location.href=\"/dossiers/recherche\"}>Rechercher</button>' +
                       '<button onClick={() => window.location.href=\"/dossiers/fiche\"}>Fiche Dossier</button>' +
                       '<button onClick={() => window.location.href=\"/dossiers/remise\"}>Remise du Dossier</button>';
  
  main.appendChild(label);
  main.appendChild(searchInput);
  main.appendChild(table);
  root.appendChild(main);
}
