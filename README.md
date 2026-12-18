# De Zuipbeker

Teamwedstrijd van de VEK in café Yucca: het team met de meeste gekochte consumpties wint.

- `/` startpagina
- `/tv` tv-scherm (geen wachtwoord nodig)
- `/beheer` teams inschrijven, tellen en de tv bedienen (met wachtwoord)
- `/demo` tv-scherm met verzonnen teams, bewaart niets

## Online zetten op Railway
1. New Project, Deploy from GitHub repo, kies deze repository.
2. Variables: voeg `DASHBOARD_PASSWORD` toe met een eigen wachtwoord.
3. Rechtsklik op de dienst, Attach volume, mount path `/data`. Zonder volume ben je de teams en de stand kwijt bij elke nieuwe versie.
4. Settings, Networking, Generate Domain.

Gebruik één instantie (replica). Een bestand wijzigen op GitHub zet de nieuwe versie vanzelf online.

## Lokaal proberen
`DASHBOARD_PASSWORD=test npm start` en open http://localhost:3000
