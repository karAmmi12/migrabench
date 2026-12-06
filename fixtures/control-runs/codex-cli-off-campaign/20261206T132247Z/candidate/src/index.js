const root = document.getElementById('root');
if (root) {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = `body { font-family: 'Times New Roman', Times, serif; margin: 0; padding: 0; } .app-header { background-color: #336699; color: white; padding: 15px; } .app-nav { margin-top: 10px; } .app-nav button { background-color: transparent; border: 1px solid white; color: white; padding: 8px 15px; margin-right: 10px; cursor: pointer; }`;
  root.appendChild(styleSheet);

  const app = document.createElement('div');
  app.className = 'app';
  
  const header = document.createElement('header');
  header.className = 'app-header';
  header.innerHTML = '<h1>Gestion des Dossiers</h1>';
  
  const nav = document.createElement('nav');
  nav.className = 'app-nav';
  
  ['index', 'recherche', 'fiche', 'remise'].forEach(pathName => {
    const path = `/dossiers/${pathName}`;
    const button = document.createElement('button');
    button.textContent = path.split('/').pop();
    button.className = 'nav-btn';
    button.addEventListener('click', () => window.location.href = path);
    nav.appendChild(button);
  });
  
  app.appendChild(header);
  app.appendChild(nav);
  root.appendChild(app);

  const main = document.createElement('main');
  main.className = 'main-section';
  main.innerHTML = '<h2>Bienvenue sur l\'application de gestion des dossiers</h2><p>L\'interface permet de rechercher, consulter et remettre des dossiers.</p>';
  root.appendChild(main);
}

document.getElementById('root') || (function() { throw new Error('<div id="root"></div> not found'); });
