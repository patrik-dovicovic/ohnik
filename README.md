# ohnik 🔥

Súkromná webová appka (PWA) na posielanie **jednorazových fotiek** medzi kamarátmi.
Odfotíš, napíšeš text do stredu, vyberieš kamoša, pošleš. Fotku si príjemca pozrie **len raz**,
môže odpovedať fotkou a v jej pravom hornom rohu bude malá pôvodná fotka.

- registrácia len cez **username + meno + heslo** (žiadny mail, žiadne číslo)
- priatelia sa pridávajú podľa username (priateľstvo je hneď obojstranné)
- foťák je **natívny iPhone fotoaparát** (plná kvalita, žiadne pýtanie povolenia na kameru)
- text v páse cez stred fotky, dá sa ťahať hore/dole
- zoznam konverzácií ako v DM, stav *Odoslané / Otvorené / Nová fotka*
- **upozornenia** cez Web Push (iPhone iOS 16.4+, keď je appka pridaná na plochu), povolenie sa pýta raz
- všetko sa ukladá do **Postgresu** (aj fotky). Po otvorení ostáva fotka v DB, len sa už nedá znova stiahnuť
- nastavenia: zmena mena, hesla, upozornenia, odoberanie priateľov, odhlásenie

Stack: Node 22 + Express, PostgreSQL 16, čisté HTML/CSS/JS bez frameworku, Docker Compose.

## Spustenie na serveri

Na serveri už beží nginx na 443, takže ohnik beží úplne oddelene v Dockeri a
je dostupný **len na `127.0.0.1:8087`**. Von ho púšťa existujúci nginx na subdoméne.

```bash
git clone https://github.com/patrik-dovicovic/ohnik.git
cd ohnik
cp .env.example .env
nano .env            # nastav POSTGRES_PASSWORD, PUBLIC_URL, ideálne aj INVITE_CODE
docker compose up -d --build
docker compose logs -f app   # malo by tam byť „ohnik beží na porte 3000“
curl http://127.0.0.1:8087/api/health
```

VAPID kľúče pre upozornenia sa vygenerujú samé pri prvom štarte a uložia sa do databázy.
(Ak ich chceš mať v `.env`, nastav `VAPID_PUBLIC_KEY` a `VAPID_PRIVATE_KEY` a pridaj ich do `environment` v compose.)

**Pozývací kód:** keď vyplníš `INVITE_CODE`, zaregistruje sa len ten, kto ho pozná. Inak sa môže registrovať ktokoľvek, kto pozná adresu.

### DNS

Pridaj A (a prípadne AAAA) záznam, napr. `ohnik.tvoja-domena.sk` → IP servera.

### nginx

Vytvor `/etc/nginx/sites-available/ohnik` (najprv len port 80, certbot si potom doplní HTTPS):

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name ohnik.tvoja-domena.sk;

    # fotky z iPhonu môžu mať pár MB
    client_max_body_size 20m;

    location / {
        proxy_pass http://127.0.0.1:8087;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/ohnik /etc/nginx/sites-enabled/ohnik
sudo nginx -t && sudo systemctl reload nginx
```

### HTTPS cez certbot

```bash
sudo apt install certbot python3-certbot-nginx   # ak ešte nie je
sudo certbot --nginx -d ohnik.tvoja-domena.sk
# vyber presmerovanie HTTP -> HTTPS
sudo certbot renew --dry-run                      # kontrola automatického obnovovania
```

Certbot upraví súbor `ohnik` (pridá `listen 443 ssl` a cesty k certifikátom). Ostatné weby na nginx sa nemenia.
HTTPS je povinné: bez neho nefunguje service worker, upozornenia ani prihlasovacie cookie (`COOKIE_SECURE=true`).

### Aktualizácia

```bash
cd ohnik
git pull
docker compose up -d --build
```

### Záloha databázy

```bash
docker compose exec -T db pg_dump -U ohnik ohnik | gzip > ohnik-$(date +%F).sql.gz
```

Dáta sú v Docker volume `ohnik_ohnik-db`. `docker compose down` ich nezmaže, `docker compose down -v` áno.

## Na iPhone

1. Otvor `https://ohnik.tvoja-domena.sk` v **Safari**.
2. Zdieľať → **Pridať na plochu**.
3. Otvor ohnik z plochy, zaregistruj sa a ťukni na **Zapnúť** pri upozorneniach (pýta sa len raz).

Fotky sa robia cez systémový fotoaparát, takže appka nikdy nepýta povolenie na kameru.
Vedľa spúšte je aj tlačidlo na výber z galérie.

## Lokálny vývoj

```bash
docker compose up -d db   # alebo vlastný Postgres
npm install
DATABASE_URL=postgres://ohnik:heslo@localhost:5432/ohnik COOKIE_SECURE=false npm start
```

(Pre lokálny Postgres z compose treba dočasne pridať `ports: ["127.0.0.1:5432:5432"]` k službe `db`.)

Ikony sa generujú z `public/icons/logo.svg` príkazom `node scripts/render-icons.js` (potrebuje Playwright).

## Ako to funguje

| Tabuľka | Čo je v nej |
|---|---|
| `users` | username, meno, bcrypt hash hesla |
| `sessions` | prihlásenia (v cookie je náhodný token, v DB len jeho hash) |
| `friendships` | priateľstvá (dva riadky na pár) |
| `photos` | samotné JPEG dáta |
| `snaps` | kto komu poslal ktorú fotku, kedy ju otvoril, na čo odpovedá |
| `push_subscriptions` | odbery upozornení pre jednotlivé zariadenia |
| `app_config` | VAPID kľúče |

Text a malá fotka v rohu odpovede sa „vpália“ do obrázka priamo v telefóne pred odoslaním.
Otvorenie fotky je jeden atomický `UPDATE … WHERE opened_at IS NULL`, takže druhýkrát server vráti `410 Gone`.
