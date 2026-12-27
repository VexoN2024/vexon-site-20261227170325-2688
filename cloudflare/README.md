# Vexon Core

Die Website und der KI-Endpunkt laufen gemeinsam auf Cloudflare Workers. Das offene Modell GPT-OSS 20B wird über Workers AI ausgeführt. Besucher brauchen keinen eigenen KI-Key.

## Start

1. Erstelle ein Cloudflare-Konto unter https://dash.cloudflare.com/.
2. Installiere Node.js, öffne ein Terminal in diesem Ordner und führe `npm install` aus.
3. Führe `npx wrangler login` aus und melde dich im Browser an.
4. Führe `npm run deploy` aus.
5. Öffne die von Wrangler ausgegebene workers.dev-Adresse. Die Website erkennt den KI-Endpunkt automatisch.

Cloudflare bietet laut Dokumentation 10.000 Workers-AI-Neurons pro Tag im Free-Plan. Bei ausgeschöpftem Kontingent können Anfragen fehlschlagen. Aktuelle Bedingungen stehen unter https://developers.cloudflare.com/workers-ai/platform/pricing/.

Die GitHub-Pages-Adresse kann den Worker nicht automatisch als gleichen Ursprung verwenden. Verwende für den KI-Betrieb die ausgegebene workers.dev-Adresse. Die vorhandene GitHub-Pages-Version bleibt separat erreichbar.

Sprachausgabe und Mikrofon verwenden die Funktionen des Browsers. Verfügbare Stimmen hängen vom Gerät ab. Die automatische Sprachwahl nutzt die Browsereinstellungen. Die Sprache ist manuell umstellbar.

## Sprachsteuerung und ElevenLabs

Der Visual Core bietet einen Freihändig-Modus und Befehle wie „Öffne Einstellungen“, „Öffne Code Studio“ und „Pausiere Animation“. Die Befehle bedienen die Vexon-Oberfläche.

Für ElevenLabs wird im Worker die Variable `ELEVENLABS_API_KEY` benötigt. Optional kann `ELEVENLABS_VOICE_ID` eine andere freigegebene Stimme auswählen. Standardmäßig ist die baritonale Stimme Eldrin vorgesehen. Ohne die Verbindung wird die Browserstimme verwendet. ElevenLabs berechnet Sprachgenerierung nach dem jeweiligen Tarif.

## Lokale Tests

Mit `npm test` werden die Worker-Abläufe mit einem simulierten KI-Ergebnis geprüft. `npm run dev` nutzt für Workers AI eine Cloudflare-Verbindung und kann Kontingent verbrauchen.
