# Sample people and homes

Made-up accounts for trying out TuCasa on your own computer. The script refuses to run against anything but a local database.

Everyone uses the password in `password.txt`, which isn't in git. If it's missing, `add` makes a new one. Log in at https://dev.tucasa.local, because a log-in on `localhost` doesn't stick.

| Who | Role | Email | Homes |
|---|---|---|---|
| Folake Adebayo | Landlord | folake@tucasa.test | Mini flat in Yaba, 3-bed flat in Ikeja GRA (Kunle looks after both) |
| Segun Ogunleye | Landlord | segun@tucasa.test | Self-contained near FUTA, 2-bed flat in Akure |
| Bisi Oyelaran | Landlord | bisi@tucasa.test | Self-contained in Ogbomosho, mini flat in Ile-Ife |
| Kunle Ajayi | Agent | kunle@tucasa.test | Folake's two homes |
| Amaka Nwosu | Tenant, ID checked | amaka@tucasa.test | |
| Dayo Balogun | Tenant, nothing checked yet | dayo@tucasa.test | |

Each home has photos, a video tour, a 360° photo of the main rooms and a floor plan. They were all made on a computer from one set of measurements, so they match each other. The site reads them from the local file store, under `samples/`. The originals are in `pictures/` here, which isn't in git because it's 22 MB.

Phone numbers start with 0000, so they can't reach a real person.

    docker exec tu_casa_be-api-1 node scripts/samples/samples.mjs add
    docker exec tu_casa_be-api-1 node scripts/samples/samples.mjs remove
