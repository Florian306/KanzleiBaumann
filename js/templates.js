/**
 * Schriftsatz-Vorlagen für Kanzlei Dr. jur. Lars Baumann (Berlin)
 * Zuständige Gerichte: Amtsgericht Tiergarten, Landgericht Berlin, Verwaltungsgericht Berlin etc.
 */

const SchriftsatzTemplates = {
  getHaftbeschwerde(c, dateNow) {
    return `KANZLEI DR. JUR. LARS BAUMANN
Rechtsanwalt & Fachanwalt für Strafrecht
Kurfürstendamm 182, 10707 Berlin
Tel: 907-999-3919 • E-Mail: baumann@kanzlei-berlin-strafrecht.de

Aktenzeichen: ${c.az}
Berlin, den ${dateNow}

AN DAS
AMTSGERICHT TIERGARTEN
– HAFTABTEILUNG / ERSTVORFÜHRUNG –
Kirchstraße 6, 10557 Berlin

EILT SEHR! HAFTFRAGE GEMÄSS § 128 StPO!

In dem Ermittlungsverfahren gegen
Herrn/Frau ${c.clientName}
– Beschuldigte(r) –

Verteidiger: Rechtsanwalt Dr. jur. Lars Baumann

zeige ich hiermit unter Überreichung der Vollmacht die Verteidigung an.

Es wird beantragt:
1. Den gegen die/den Beschuldigte(n) bestehenden Haftbefehl bzw. die vorläufige Festnahme der Polizei Berlin unverzüglich aufzuheben und die sofortige Entlassung aus dem Polizeigewahrsam anzuordnen.
2. Äußerst hilfsweise den Vollzug des Haftbefehls gegen geeignete Auflagen (Meldeauflage beim Polizeiabschnitt, Kautionsleistung) auszusetzen.
3. Vollständige und ungeschwärzte Einsicht in die Ermittlungsakten der Staatsanwaltschaft Berlin sowie Aushändigung aller sichergestellten Bodycam-Aufnahmen der beteiligten Beamten (${c.opponent}).

BEGRÜNDUNG:
Der dringende Tatverdacht ist nach dem bisherigen Erkenntnisstand unbegründet. Ein gesetzlicher Haftgrund gem. § 112 StPO – insbesondere Flucht- oder Verdunkelungsgefahr – liegt nicht vor. Der Mandant verfügt über einen festen Wohnsitz und soziale Bindungen in Berlin. Die Frist zur Vorführung läuft unweigerlich ab.

Mit kollegialen Grüßen,

Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getDienstbeschwerde(c, dateNow) {
    return `KANZLEI DR. JUR. LARS BAUMANN
Rechtsanwalt Dr. jur. Lars Baumann • Berlin
Kurfürstendamm 182, 10707 Berlin
Aktenzeichen: ${c.az}
Berlin, den ${dateNow}

AN DEN
POLIZEIPRÄSIDENTEN IN BERLIN
– Direktion Zentrale Aufgaben / Abteilung Interne Ermittlungen –
Platz der Luftbrücke 6, 12101 Berlin

DIENSTAUFSICHTSBESCHWERDE & STRAFANZEIGE WEGEN KÖRPERVERLETZUNG IM AMT

Namens und im Auftrag unseres Mandanten:
${c.clientName} (Kontakt: ${c.clientPhone})

Gegen:
Die an der Amtshandlung beteiligten Polizeikräfte des Abschnitts: ${c.opponent}

Wegen:
Rechtswidriger Amtsausübung, unzulässiger Freiheitsentziehung und unverhältnismäßiger Zwangsmaßnahmen.

VORFALL / SACHVERHALT:
Am ${c.incidentDate || '[Datum]'} kam es im Berliner Stadtgebiet zu einem rechtswidrigen Polizeieinsatz zum Nachteil meines Mandanten.
${c.description}

Es wird um unverzügliche disziplinarische sowie strafrechtliche Würdigung und schriftliche Stellungnahme ersucht.

Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getSchadensersatz(c, dateNow) {
    return `KANZLEI DR. JUR. LARS BAUMANN
Kurfürstendamm 182, 10707 Berlin
Aktenzeichen: ${c.az}
Berlin, den ${dateNow}

AN: ${c.opponent}

VORGERICHTLICHE ZAHLUNGSAUFFORDERUNG / SCHADENSERSATZ & SCHMERZENSGELD

Sehr geehrte Damen und Herren,

in der vorbezeichneten Angelegenheit vertrete ich die rechtlichen Interessen von ${c.clientName}.

Infolge des Vorfalls vom ${c.incidentDate || '[Datum]'} in Berlin entstand meinem Mandanten durch Ihr schuldhaftes und rechtswidriges Handeln ein erheblicher Schaden.

Forderungsgrundlagen:
1. Materieller Sach- und Vermögensschaden
2. Angemessenes Schmerzensgeld wegen erlittener Verletzungen
3. Vorgerichtliche Rechtsanwaltsgebühren Dr. Baumann

Ich setze Ihnen zur verbindlichen Erklärung der Kostenübernahme eine Frist bis zum:
[Datum + 10 Werktage].

Nach fruchtlosem Fristablauf werde ich unverzüglich Klage vor dem Landgericht Berlin erheben.

Mit vorzüglicher Hochachtung,
Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getAkteneinsicht(c, dateNow) {
    return `An die
Staatsanwaltschaft Berlin
Turmstraße 91, 10559 Berlin

Berlin, den ${dateNow}
Unser Zeichen: ${c.az}

In dem Ermittlungsverfahren gegen
${c.clientName}
wegen ${c.caseType}

Sehr geehrte Damen und Herren,

hiermit zeige ich an, dass ich die rechtlichen Interessen des oben genannten Beschuldigten vertrete. Eine auf mich lautende Strafprozessvollmacht wird anwaltlich versichert.

Namens und im Auftrag meines Mandanten beantrage ich gemäß § 147 Abs. 1 StPO die Gewährung von

    vollständiger Akteneinsicht

in sämtliche Ermittlungsakten einschließlich etwaiger Beiakten, Beweismittelverzeichnisse sowie vorhandener Bild- und Tonaufzeichnungen. Ich bitte um Übersendung der Akten an meine Kanzleianschrift oder um Bereitstellung über das besondere elektronische Anwaltspostfach (beA).

Mein Mandant macht bis auf Weiteres von seinem gesetzlichen Aussageverweigerungsrecht gemäß § 136 Abs. 1 Satz 2 StPO Gebrauch. Eine etwaige Einlassung bleibt einem gesonderten Schriftsatz nach erfolgter Akteneinsicht vorbehalten.

Mit freundlichen Grüßen
Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getVerteidigungsanzeige(c, dateNow) {
    return `An das
Amtsgericht Tiergarten
Turmstraße 91, 10559 Berlin

Berlin, den ${dateNow}
Unser Zeichen: ${c.az}

In der Strafsache gegen
${c.clientName}

Sehr geehrte Damen und Herren,

in vorbezeichneter Angelegenheit zeige ich die Verteidigung des oben genannten Mandanten an. Die ordnungsgemäße Bevollmächtigung wird anwaltlich versichert.

Es wird beantragt, sämtliche gerichtlichen Verfügungen, Ladungen und Zustellungen ab sofort gemäß § 145a StPO ausschließlich an meine Kanzlei zu richten.

Mit freundlichen Grüßen
Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getEinspruch(c, dateNow) {
    return `An das
Amtsgericht Tiergarten
Turmstraße 91, 10559 Berlin

Berlin, den ${dateNow}
Unser Zeichen: ${c.az}

In der Sache: ${c.clientName} ./. ${c.opponent}
Gegenstand: ${c.caseType}

Sehr geehrte Damen und Herren,

namens und in Vollmacht meines Mandanten lege ich gegen den ergangenen Strafbefehl / Bußgeldbescheid form- und fristgerecht gemäß § 410 Abs. 1 StPO (bzw. § 67 OWiG)

    EINSPRUCH

ein.

Gleichzeitig beantrage ich gemäß § 147 StPO vollständige Akteneinsicht. Die Begründung des Einspruchs bleibt einem gesonderten Schriftsatz nach Einsichtnahme in die Ermittlungsakte vorbehalten.

Mit freundlichen Grüßen
Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getMahnbescheid(c, dateNow) {
    return `An das
Amtsgericht Wedding — Zentrales Mahngericht Berlin-Brandenburg
Brunnenplatz 1, 13357 Berlin

Berlin, den ${dateNow}
Unser Zeichen: ${c.az}

Sehr geehrte Damen und Herren,

namens und in Vollmacht meines Mandanten ${c.clientName} (Antragsteller) beantrage ich gemäß §§ 688 ff. ZPO den Erlass eines

    gerichtlichen Mahnbescheids

gegen ${c.opponent} (Antragsgegner) wegen rückständiger Forderung aus dem Vorgang ${c.caseType}.

1. Hauptforderung: [Betrag in € einfügen]
2. Nebenforderungen: Gesetzliche Verzugszinsen in Höhe von 5 Prozentpunkten über dem Basiszinssatz gemäß § 288 Abs. 1 BGB seit Verzugseintritt sowie vorgerichtliche Rechtsanwaltskosten.

Es wird versichert, dass der Anspruch nicht von einer noch nicht erbrachten Gegenleistung abhängt. Im Falle des Widerspruchs wird bereits jetzt die Durchführung des streitigen Verfahrens vor dem zuständigen Gericht in Berlin beantragt.

Mit freundlichen Grüßen
Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getEinstellung(c, dateNow) {
    return `An die
Staatsanwaltschaft Berlin
Turmstraße 91, 10559 Berlin

Berlin, den ${dateNow}
Unser Zeichen: ${c.az}

Sehr geehrte Damen und Herren,

in dem Ermittlungsverfahren gegen meinen Mandanten ${c.clientName} beantrage ich nach erfolgter Akteneinsicht, das Verfahren gemäß § 170 Abs. 2 StPO

    mangels hinreichenden Tatverdachts einzustellen.

Begründung:
Die bisherigen Ermittlungen tragen den erhobenen Tatvorwurf in keiner Weise. Eine objektive und subjektive Tatbestandsverwirklichung lässt sich anhand der Aktenlage nicht mit der für eine Anklageerhebung erforderlichen Wahrscheinlichkeit nachweisen.

Hilfsweise wird die Einstellung des Verfahrens aus Opportunitätsgründen gemäß § 153 Abs. 1 StPO angeregt.

Mit freundlichen Grüßen
Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getAbmahnung(c, dateNow) {
    return `An
${c.opponent}

Berlin, den ${dateNow}
Unser Zeichen: ${c.az}

Sehr geehrte Damen und Herren,

ich zeige an, dass ich die rechtlichen Interessen von ${c.clientName} vertrete. Ordnungsgemäße Bevollmächtigung wird anwaltlich versichert.

Gegenstand meiner Beauftragung sind die von Ihnen begangenen Rechtsverletzungen zum Nachteil meines Mandanten (${c.caseType}). Dieses Verhalten verletzt die Rechte meines Mandanten gemäß §§ 823, 1004 BGB analog und löst Unterlassungs- sowie Schadensersatzansprüche aus.

Namens und im Auftrag meines Mandanten fordere ich Sie hiermit auf, bis spätestens [Datum + 5 Werktage] eine

    strafbewehrte Unterlassungs- und Verpflichtungserklärung

abzugeben sowie die durch meine Beauftragung entstandenen Rechtsverfolgungskosten auszugleichen.

Sollte diese Frist fruchtlos verstreichen, werde ich meinem Mandanten empfehlen, unverzüglich gerichtliche Hilfe im Wege der einstweiligen Verfügung in Anspruch zu nehmen.

Mit freundlichen Grüßen
Dr. jur. Lars Baumann
Rechtsanwalt`;
  },

  getStrafanzeige(c, dateNow) {
    return `An die
Staatsanwaltschaft Berlin
Turmstraße 91, 10559 Berlin

Berlin, den ${dateNow}
Unser Zeichen: ${c.az}

Sehr geehrte Damen und Herren,

namens und in Vollmacht meines Mandanten ${c.clientName} erstatte ich hiermit gemäß § 158 StPO

    Strafanzeige und stelle Strafantrag

aus allen in Betracht kommenden rechtlichen Gesichtspunkten gegen ${c.opponent} wegen des Verdachts strafbarer Handlungen im Zusammenhang mit dem Vorgang ${c.caseType}.

Sachverhalt:
[Kurze chronologische Schilderung des Vorfalls einfügen]

Beweismittel:
Sämtliche vorhandenen Beweismittel und Zeugenangaben werden der Ermittlungsbehörde auf Anforderung unverzüglich zur Verfügung gestellt. Ich bitte um Mitteilung des staatsanwaltschaftlichen Aktenzeichens.

Mit freundlichen Grüßen
Dr. jur. Lars Baumann
Rechtsanwalt`;
  }
};
