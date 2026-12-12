// applica il tema prima del caricamento per evitare lampi di colore
try { if (localStorage.getItem("tema") === "scuro") document.documentElement.classList.add("dark"); } catch (e) {}
