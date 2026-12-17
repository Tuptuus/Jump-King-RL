# Jump King – prototyp

Klon Jump Kinga (lód, wiatr, śnieg) budowany pod eksperymenty z uczeniem ze wzmocnieniem.
Logika gry (`src/core`) nie zależy od DOM, renderowanie na canvasie jest osobno.

## Uruchomienie

```
npm install
npm run dev      # gra w przeglądarce
npm test         # testy (Vitest)
npm run build    # sprawdzenie typów + build
```

## Sterowanie

| Klawisz | Akcja |
|---|---|
| ← → / A D | chód |
| Spacja / ↑ / W | trzymaj = ładowanie, puść = skok (kierunek z klawisza trzymanego w ostatnich 4 klatkach ładowania) |
| P | pauza |
| N | następna klatka (włącza pauzę) |
| R | reset świata (z ziarnem z panelu – ziarno ustala fazę wiatru) |
| PgUp / PgDn | przeniesienie postaci na ekran wyżej / niżej (pole „Ekran” w panelu: na dowolny) |
| klik na planszy | przeniesienie postaci w kliknięte miejsce (stopy w miejscu kliknięcia) |

Panel po prawej: odczyt stanu, statystyki ostatniego skoku, log zdarzeń, nagrywanie i odtwarzanie
sekwencji wejść.

## Fizyka

Fizyka odwzorowuje oryginał klatka po klatce: to port jądra fizyki z
[jumpking-rl](https://github.com/TranBaDat2607/jumpking-rl) (licencja MIT, zob. `THIRD_PARTY_NOTICES.md`),
które powstało z dekompilacji `JumpKing.exe` i zostało sprawdzone przez odtworzenie speedrunów TAS.
Najważniejsze cechy:

- stały krok 60 Hz, arytmetyka float32 (`Math.fround`), hitbox 18×26 obcinany do całych pikseli;
- kolizje na siatce kafelków 8×8 z cofaniem piksel po pikselu; kolizje liczone dla ekranu kamery
  i dwóch sąsiednich, kamera jest częścią stanu gry;
- skok: moc = czas ładowania / 0,6 s, `vy = −8,742858 × moc`, `vx = ±3,5`; pełne ładowanie odpala skok samo;
- ściana: `vx × −0,5`; sufit: `vy = 0`, `vx × 0,5`; skosy: prędkość rzutowana na skos;
- splat po lądowaniu przy maksymalnej prędkości spadania (10), 0,5 s leżenia, wstanie klawiszem;
- lód: tarcie 0,1 na klatkę; śnieg: brak chodzenia, skok o mocy ≤ 0,2 nie startuje, < 0,3 jest podbijany do 0,3;
- wiatr: `0,1 × wave(t)` dodawane do `vx`, okres ok. 13 s zegara gry; działa w locie tylko po staniu
  na wietrznym ekranie albo po spadnięciu na niego z góry (zatrzask), nie działa na śniegu.

## Plansza testowa

Trzy ekrany na siatce 8 px. Kolor platformy to typ podłoża: brąz = zwykłe, błękit = lód, biel = śnieg.
Na drugim ekranie jest skos, górny ekran jest wietrzny (wskaźnik w prawym górnym rogu).

## Mapy

`src/maps/jumpking.json` zawiera hitboxy gry głównej Jump Kinga (ekrany 1–43, bez DLC) jako prostokąty,
bez żadnych grafik z gry: bloki z typem podłoża, skosy 8×8 z kierunkiem i informację o wietrze.
Plik jest generowany z `Content/level.xnb` własnej kopii gry:

```
npm run extract-level -- "<ścieżka do Jump King>/Content"
```

Meta jak w oryginale: stanie na ekranie 43 ze środkiem postaci na x ≥ 336.

## Struktura

```
src/core      fizyka, kolizje, wiatr, RNG, budowa map (bez DOM)
src/maps      dane map
src/render    rysowanie na canvasie
src/input     klawiatura
src/debug     panel i pomiar skoków
scripts       ekstrakcja hitboxów z plików gry
tests         testy rdzenia
```
