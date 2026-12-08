#!/usr/bin/env python3
"""Zeichnet deutsche Verkehrszeichen als SVG nach (public/signs/*.svg) und schreibt questions/verkehrszeichen.json.
Amtliche Verkehrszeichen sind gemeinfrei (§ 5 UrhG); diese Zeichnungen sind vereinfachte, eigene Nachbildungen.
Aufruf: python3 tools/gen-signs.py"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'signs')
os.makedirs(OUT, exist_ok=True)

RED, BLUE, YEL, GRN, BLK, GRY, WHT = '#c4161c', '#0b5aa6', '#f7c600', '#00843d', '#111', '#6b6b6b', '#fff'
FONT = "font-family=\"'DIN 1451 Mittelschrift','Arial Narrow',Arial,Helvetica,sans-serif\" font-weight=\"700\""

def svg(body, w=200, h=200):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">{body}</svg>\n'

def text(t, x=100, y=100, size=70, color=BLK, extra=''):
    return f'<text x="{x}" y="{y}" {FONT} font-size="{size}" fill="{color}" text-anchor="middle" dominant-baseline="central" {extra}>{t}</text>'

# ---------- Grundformen ----------
def ring(inner='', fill=WHT):
    return (f'<circle cx="100" cy="100" r="97" fill="#fff" stroke="#bbb" stroke-width="1.5"/>'
            f'<circle cx="100" cy="100" r="93" fill="{RED}"/><circle cx="100" cy="100" r="72" fill="{fill}"/>{inner}')

def blue_circle(inner=''):
    return f'<circle cx="100" cy="100" r="97" fill="#fff" stroke="#bbb" stroke-width="1.5"/><circle cx="100" cy="100" r="93" fill="{BLUE}"/>{inner}'

def tri(inner='', down=False):
    pts = '100,12 190,168 10,168' if not down else '100,188 190,32 10,32'
    inn = '100,52 155,146 45,146' if not down else '100,148 155,54 45,54'
    return (f'<polygon points="{pts}" fill="#fff" stroke="#bbb" stroke-width="10" stroke-linejoin="round"/>'
            f'<polygon points="{pts}" fill="{RED}" stroke="{RED}" stroke-width="4" stroke-linejoin="round"/>'
            f'<polygon points="{inn}" fill="#fff" stroke="#fff" stroke-width="10" stroke-linejoin="round"/>{inner}')

def square(inner='', color=BLUE):
    return f'<rect x="4" y="4" width="192" height="192" rx="16" fill="#fff" stroke="#bbb" stroke-width="1.5"/><rect x="10" y="10" width="180" height="180" rx="12" fill="{color}"/>{inner}'

def diamond(inner=''):
    return (f'<polygon points="100,4 196,100 100,196 4,100" fill="#fff" stroke="#999" stroke-width="2" stroke-linejoin="round"/>'
            f'<polygon points="100,30 170,100 100,170 30,100" fill="{YEL}"/>{inner}')

def stripes(n=5, color=BLK, width=5, r=72, gap=13):
    """diagonale Linien (von rechts oben nach links unten) in einem Kreis"""
    lines = ''.join(f'<line x1="{100 + (i - (n - 1) / 2) * gap + 60}" y1="{40 + (i - (n - 1) / 2) * gap}" x2="{100 + (i - (n - 1) / 2) * gap - 60}" y2="{160 + (i - (n - 1) / 2) * gap}" stroke="{color}" stroke-width="{width}"/>' for i in range(n))
    return f'<clipPath id="c"><circle cx="100" cy="100" r="{r}"/></clipPath><g clip-path="url(#c)">{lines}</g>'

def bicycle(color=WHT, s=1.0, dx=0, dy=0, w=7):
    g = (f'<g transform="translate({dx},{dy}) scale({s})" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round">'
         '<circle cx="62" cy="120" r="24"/><circle cx="138" cy="120" r="24"/>'
         '<polyline points="62,120 97,120 84,84 62,120"/><polyline points="97,120 124,86 138,120"/><line x1="84" y1="84" x2="124" y2="86"/>'
         '<line x1="74" y1="80" x2="94" y2="80"/><line x1="118" y1="76" x2="132" y2="72"/></g>')
    return g

def car_rear(x, y, color):
    return (f'<g transform="translate({x},{y})" fill="{color}"><path d="M8,18 L14,4 Q15,0 20,0 L40,0 Q45,0 46,4 L52,18 Z"/>'
            f'<rect x="0" y="16" width="60" height="22" rx="5"/><rect x="4" y="36" width="10" height="9" rx="2"/><rect x="46" y="36" width="10" height="9" rx="2"/>'
            f'<rect x="7" y="5" width="46" height="1" fill="none"/></g>')

def arrow(d, color=WHT):
    return f'<path d="{d}" fill="{color}"/>'

# ---------- Die Zeichen ----------
S = {}  # id -> (svg, w, h)
S['205'] = svg(tri(down=True))
S['206'] = svg('<polygon points="58,4 142,4 196,58 196,142 142,196 58,196 4,142 4,58" fill="#fff" stroke="#bbb" stroke-width="1.5"/>'
               f'<polygon points="61,11 139,11 189,61 189,139 139,189 61,189 11,139 11,61" fill="{RED}"/>'
               f'<polygon points="64,18 136,18 182,64 182,136 136,182 64,182 18,136 18,64" fill="none" stroke="#fff" stroke-width="4"/>'
               + text('STOP', 100, 102, 52, WHT))
S['306'] = svg(diamond())
S['307'] = svg(diamond('<clipPath id="d"><polygon points="100,30 170,100 100,170 30,100"/></clipPath><g clip-path="url(#d)">'
                       + ''.join(f'<line x1="{60 + i * 18}" y1="20" x2="{-20 + i * 18}" y2="180" stroke="{GRY}" stroke-width="6"/>' for i in range(10)) + '</g>'))
S['301'] = svg(tri(f'<polygon points="94,76 106,76 112,140 88,140" fill="{BLK}"/><rect x="66" y="98" width="68" height="7" fill="{BLK}"/>'))
S['102'] = svg(tri(f'<rect x="94" y="72" width="12" height="68" fill="{BLK}"/><rect x="68" y="100" width="64" height="12" fill="{BLK}"/>'))
S['101'] = svg(tri(f'<rect x="93" y="70" width="14" height="46" rx="4" fill="{BLK}"/><circle cx="100" cy="131" r="8" fill="{BLK}"/>'))
S['250'] = svg(ring())
S['267'] = svg(f'<circle cx="100" cy="100" r="97" fill="#fff" stroke="#bbb" stroke-width="1.5"/><circle cx="100" cy="100" r="93" fill="{RED}"/><rect x="38" y="86" width="124" height="28" fill="#fff"/>')
S['274'] = svg(ring(text('30', 100, 104, 84)))
S['275'] = svg(blue_circle(text('30', 100, 104, 84, WHT)))
S['278'] = svg(f'<circle cx="100" cy="100" r="97" fill="#fff" stroke="#bbb" stroke-width="1.5"/><circle cx="100" cy="100" r="86" fill="#fff" stroke="{GRY}" stroke-width="5"/>'
               + text('60', 100, 104, 84, GRY) + stripes(5, BLK, 4, 84, 11))
S['282'] = svg(f'<circle cx="100" cy="100" r="97" fill="#fff" stroke="#bbb" stroke-width="1.5"/><circle cx="100" cy="100" r="86" fill="#fff" stroke="{BLK}" stroke-width="2"/>' + stripes(5, BLK, 4, 84, 11))
S['283'] = svg(f'<circle cx="100" cy="100" r="97" fill="#fff" stroke="#bbb" stroke-width="1.5"/><circle cx="100" cy="100" r="93" fill="{RED}"/><circle cx="100" cy="100" r="72" fill="{BLUE}"/>'
               f'<clipPath id="h"><circle cx="100" cy="100" r="72"/></clipPath><g clip-path="url(#h)" stroke="{RED}" stroke-width="20"><line x1="40" y1="40" x2="160" y2="160"/><line x1="160" y1="40" x2="40" y2="160"/></g>')
S['286'] = svg(f'<circle cx="100" cy="100" r="97" fill="#fff" stroke="#bbb" stroke-width="1.5"/><circle cx="100" cy="100" r="93" fill="{RED}"/><circle cx="100" cy="100" r="72" fill="{BLUE}"/>'
               f'<clipPath id="h"><circle cx="100" cy="100" r="72"/></clipPath><g clip-path="url(#h)" stroke="{RED}" stroke-width="20"><line x1="40" y1="40" x2="160" y2="160"/></g>')
S['314'] = svg(square(text('P', 100, 104, 150, WHT)))
S['357'] = svg(square(f'<rect x="88" y="64" width="24" height="112" fill="#fff"/><rect x="50" y="34" width="100" height="26" fill="{RED}"/>'))
S['220'] = svg(f'<rect x="2" y="2" width="296" height="96" rx="8" fill="#fff" stroke="#bbb" stroke-width="1.5"/><rect x="7" y="7" width="286" height="86" rx="6" fill="{BLUE}"/>'
               f'<polygon points="22,34 222,34 222,16 284,50 222,84 222,66 22,66" fill="#fff"/>' + text('Einbahnstraße', 122, 51, 26, BLUE), 300, 100)
S['209'] = svg(blue_circle(arrow('M40,90 L120,90 L120,58 L166,100 L120,142 L120,110 L40,110 Z')))
S['222'] = svg(blue_circle('<g transform="rotate(-45 100 100)">' + arrow('M100,34 L100,34 M88,36 L112,36 L112,120 L140,120 L100,168 L60,120 L88,120 Z') + '</g>'))
S['215'] = svg(blue_circle(''.join(
    f'<g transform="rotate({a} 100 100)"><path d="M100,40 A60,60 0 0 0 52,64" fill="none" stroke="#fff" stroke-width="16"/><polygon points="38,52 72,62 44,86" fill="#fff"/></g>' for a in (0, 120, 240))))
S['201'] = svg('<g transform="rotate(35 100 100)">' + ''.join(
    f'<rect x="{x}" y="88" width="{w}" height="24" fill="{c}" stroke="#bbb" stroke-width="1"/>' for x, w, c in [(2, 66, RED), (68, 64, WHT), (132, 66, RED)]) + '</g>'
    '<g transform="rotate(-35 100 100)">' + ''.join(
    f'<rect x="{x}" y="88" width="{w}" height="24" fill="{c}" stroke="#bbb" stroke-width="1"/>' for x, w, c in [(2, 66, RED), (68, 64, WHT), (132, 66, RED)]) + '</g>')
S['131'] = svg(tri(f'<rect x="84" y="66" width="32" height="78" rx="6" fill="{BLK}"/><circle cx="100" cy="82" r="9" fill="{RED}"/><circle cx="100" cy="105" r="9" fill="{YEL}"/><circle cx="100" cy="128" r="9" fill="{GRN}"/>'))
S['120'] = svg(tri(f'<path d="M70,144 L78,112 L90,90 L90,72" fill="none" stroke="{BLK}" stroke-width="8"/><path d="M130,144 L122,112 L110,90 L110,72" fill="none" stroke="{BLK}" stroke-width="8"/>'))
S['112'] = svg(tri(f'<path d="M50,140 L62,140 Q76,108 90,140 L110,140 Q124,108 138,140 L150,140 L150,146 L50,146 Z" fill="{BLK}"/>'))
S['103'] = svg(tri(f'<path d="M86,146 L86,110 Q86,84 116,80" fill="none" stroke="{BLK}" stroke-width="13"/><polygon points="112,64 136,80 112,96" fill="{BLK}"/>'))
S['262'] = svg(ring(text('5,5t', 100, 104, 56)))
S['265'] = svg(ring(text('3,8m', 100, 104, 50) + f'<polygon points="86,34 114,34 100,52" fill="{BLK}"/><polygon points="86,166 114,166 100,148" fill="{BLK}"/>'))
S['264'] = svg(ring(text('2m', 100, 104, 56) + f'<polygon points="34,86 34,114 52,100" fill="{BLK}"/><polygon points="166,86 166,114 148,100" fill="{BLK}"/>'))
S['276'] = svg(ring(car_rear(38, 78, RED) + car_rear(102, 78, BLK)))
zone = lambda circle: svg(f'<rect x="4" y="4" width="192" height="252" rx="10" fill="#fff" stroke="{BLK}" stroke-width="4"/>'
                          f'<g transform="translate(30,22) scale(.7)">{circle}</g>' + text('ZONE', 100, 205, 50), 200, 260)
S['274.1'] = zone(ring(text('30', 100, 104, 84)))
S['290.1'] = zone(f'<circle cx="100" cy="100" r="93" fill="{RED}"/><circle cx="100" cy="100" r="72" fill="{BLUE}"/>'
                  f'<clipPath id="h"><circle cx="100" cy="100" r="72"/></clipPath><g clip-path="url(#h)" stroke="{RED}" stroke-width="20"><line x1="40" y1="40" x2="160" y2="160"/></g>')
tafel = lambda extra='': svg(f'<rect x="3" y="3" width="294" height="154" rx="8" fill="{YEL}" stroke="{BLK}" stroke-width="5"/>'
                             + text('Musterstadt', 150, 66, 44) + text('Kreis Beispielland', 150, 116, 24) + extra, 300, 160)
S['310'] = tafel()
S['311'] = tafel(f'<line x1="16" y1="148" x2="284" y2="12" stroke="{RED}" stroke-width="14"/>')
S['330.1'] = svg(square('<polygon points="40,186 82,96 92,96 76,186" fill="#fff"/><polygon points="160,186 118,96 108,96 124,186" fill="#fff"/>'
                        f'<rect x="28" y="60" width="144" height="18" fill="#fff"/><rect x="40" y="78" width="12" height="44" fill="#fff"/><rect x="148" y="78" width="12" height="44" fill="#fff"/>'))
S['331.1'] = svg(square('<path d="M28,128 L36,104 Q40,96 50,96 L70,96 L86,74 Q90,70 98,70 L134,70 Q142,70 148,78 L162,98 Q174,100 174,112 L174,128 Z" fill="#fff"/>'
                        f'<circle cx="62" cy="132" r="15" fill="#fff" stroke="{BLUE}" stroke-width="5"/><circle cx="144" cy="132" r="15" fill="#fff" stroke="{BLUE}" stroke-width="5"/>'))
S['237'] = svg(blue_circle(bicycle(WHT, .82, 18, 4, 8)))
S['138'] = svg(tri(bicycle(BLK, .5, 50, 52, 9)))
S['401'] = svg(f'<rect x="3" y="3" width="194" height="114" rx="10" fill="{YEL}" stroke="{BLK}" stroke-width="6"/>' + text('3', 100, 62, 86), 200, 120)
S['224'] = svg(f'<circle cx="100" cy="100" r="97" fill="#fff" stroke="#bbb" stroke-width="1.5"/><circle cx="100" cy="100" r="92" fill="{GRN}"/><circle cx="100" cy="100" r="78" fill="{YEL}"/>' + text('H', 100, 104, 104, GRN))
S['380'] = svg(square(text('130', 100, 104, 80, WHT)))
S['605'] = svg(f'<clipPath id="b"><rect x="40" y="4" width="120" height="292" rx="6"/></clipPath><rect x="40" y="4" width="120" height="292" rx="6" fill="#fff" stroke="#bbb" stroke-width="2"/>'
               '<g clip-path="url(#b)">' + ''.join(f'<polygon points="40,{y} 160,{y + 70} 160,{y + 110} 40,{y + 40}" fill="{RED}"/>' for y in range(-80, 300, 80)) + '</g>', 200, 300)

for sid, data in S.items():
    with open(os.path.join(OUT, f'{sid}.svg'), 'w') as f:
        f.write(data)

# ---------- Fragen: [Zeichen, richtige Bedeutung, 3 falsche, Stufe, Erklärung] ----------
Q = 'Was bedeutet dieses Verkehrszeichen?'
rows = [
    ('205', 'Vorfahrt gewähren', ['Gefahrstelle', 'Ende der Vorfahrtstraße', 'Verbot der Einfahrt'], 1, 'Das auf der Spitze stehende Dreieck ist auch im Dunkeln oder verschneit an seiner Form zu erkennen.'),
    ('206', 'Halt! Vorfahrt gewähren – anhalten ist Pflicht', ['Grenzkontrolle', 'Parkverbot', 'Ende der Autobahn'], 1, 'An der Haltlinie muss man vollständig anhalten – auch wenn frei ist.'),
    ('306', 'Vorfahrtstraße', ['Ende der Vorfahrtstraße', 'Vorfahrt an der nächsten Kreuzung', 'Umleitung'], 1, 'Die Vorfahrt gilt bis zum nächsten Zeichen „Ende der Vorfahrtstraße“ oder „Vorfahrt gewähren“.'),
    ('307', 'Ende der Vorfahrtstraße', ['Vorfahrtstraße', 'Baustelle', 'Ende aller Verbote'], 2, 'Danach gilt wieder „rechts vor links“, sofern nichts anderes beschildert ist.'),
    ('301', 'Vorfahrt nur an der nächsten Kreuzung', ['Kreuzung mit „rechts vor links“', 'Vorfahrtstraße', 'Kirche voraus'], 2, 'Der dicke senkrechte Balken steht für die eigene, bevorrechtigte Straße.'),
    ('102', 'Kreuzung mit „rechts vor links“', ['Vorfahrt an der nächsten Kreuzung', 'Krankenhaus', 'Kreuzung mit Ampel'], 2, 'Das gleichmäßige Kreuz zeigt: Niemand hat Vorfahrt durch Schilder.'),
    ('101', 'Gefahrstelle', ['Achtung Fußgänger', 'Ausrufezeichen für Hupverbot', 'Notrufsäule'], 1, 'Meist erklärt ein Zusatzzeichen darunter, welche Gefahr droht.'),
    ('250', 'Verbot für Fahrzeuge aller Art', ['Ende aller Streckenverbote', 'Halteverbot', 'Einfahrt nur für Anlieger'], 2, 'Fahrräder darf man aber schieben – Fußgänger dürfen weitergehen.'),
    ('267', 'Verbot der Einfahrt', ['Verbot für Fahrzeuge aller Art', 'Sackgasse', 'Halt! Kontrolle'], 1, 'Man sieht es meist am Ende einer Einbahnstraße.'),
    ('274', 'Höchstgeschwindigkeit 30 km/h', ['Mindestgeschwindigkeit 30 km/h', 'Empfohlene Geschwindigkeit 30 km/h', 'Abstand mindestens 30 Meter'], 1, 'Die Mindestgeschwindigkeit hätte ein blaues Schild.'),
    ('275', 'Vorgeschriebene Mindestgeschwindigkeit 30 km/h', ['Höchstgeschwindigkeit 30 km/h', 'Richtgeschwindigkeit 30 km/h', 'Ende der Tempo-30-Zone'], 2, 'Langsamer fahren ist hier nur erlaubt, wenn Verkehr oder Wetter es erfordern.'),
    ('278', 'Ende der zulässigen Höchstgeschwindigkeit', ['Höchstgeschwindigkeit 60 km/h', 'Mindestgeschwindigkeit 60 km/h', 'Ende der Autobahn'], 2, 'Danach gilt wieder die allgemeine Höchstgeschwindigkeit.'),
    ('282', 'Ende sämtlicher Streckenverbote', ['Verbot für Fahrzeuge aller Art', 'Ende der Autobahn', 'Bahnübergang'], 2, 'Damit enden zum Beispiel Überholverbote und Tempolimits, die zuvor angeordnet waren.'),
    ('283', 'Absolutes Haltverbot', ['Eingeschränktes Haltverbot', 'Kreuzungsverbot', 'Verbot der Einfahrt'], 1, 'Hier darf man nicht einmal kurz halten.'),
    ('286', 'Eingeschränktes Haltverbot', ['Absolutes Haltverbot', 'Parken erlaubt', 'Einbahnstraße'], 1, 'Halten bis zu drei Minuten oder zum Be- und Entladen ist erlaubt.'),
    ('314', 'Parken erlaubt (Parkplatz)', ['Polizei', 'Post', 'Pannenhilfe'], 1, 'Oft regeln Zusatzzeichen, wie lange oder für wen.'),
    ('357', 'Sackgasse', ['Verbot der Einfahrt', 'Ende der Straße – nur für Fußgänger', 'Baustellenausfahrt'], 1, 'Manchmal zeigen kleine Symbole, dass Fußgänger oder Radfahrer doch durchkommen.'),
    ('220', 'Einbahnstraße', ['Vorgeschriebene Fahrtrichtung', 'Umleitung', 'Ausfahrt'], 1, 'Es zeigt die erlaubte Fahrtrichtung – meist auch für Radfahrer, sofern nicht freigegeben.'),
    ('209', 'Vorgeschriebene Fahrtrichtung: rechts', ['Rechts vorbei', 'Einbahnstraße', 'Ausfahrt rechts'], 2, 'Blaue runde Schilder sind Gebote – sie schreiben etwas vor.'),
    ('222', 'Rechts vorbeifahren', ['Vorgeschriebene Fahrtrichtung rechts', 'Abbiegen verboten', 'Umleitung'], 2, 'Man sieht es oft an Verkehrsinseln.'),
    ('215', 'Kreisverkehr', ['Wendeverbot', 'Wertstoffhof', 'Umleitung'], 1, 'Wer im Kreis fährt, hat Vorfahrt – beim Hineinfahren blinkt man nicht.'),
    ('201', 'Bahnübergang – Vorrang des Schienenverkehrs (Andreaskreuz)', ['Kreuzungsverbot', 'Achtung Baustelle', 'Halteverbot'], 1, 'Züge haben hier immer Vorrang.'),
    ('131', 'Ampel (Lichtzeichenanlage) voraus', ['Baustellenampel ausgefallen', 'Bahnübergang', 'Fußgängerüberweg'], 1, 'Das Warnschild steht vor Ampeln, die man nicht früh genug sieht.'),
    ('120', 'Verengte Fahrbahn', ['Brücke voraus', 'Steigung', 'Fahrbahn endet'], 2, 'Die Straße wird auf beiden Seiten schmaler.'),
    ('112', 'Unebene Fahrbahn', ['Schleudergefahr', 'Bodenwellen nur für Motorräder', 'Bergstrecke'], 2, 'Oft steht es vor Schlaglöchern, Wurzelaufbrüchen oder Bahngleisen.'),
    ('103', 'Kurve (rechts)', ['Vorgeschriebene Fahrtrichtung rechts', 'Kreisverkehr', 'Rechts abbiegen verboten'], 1, 'Warnschilder sind rote Dreiecke – sie stehen außerorts meist 150 bis 250 Meter vor der Gefahr.'),
    ('262', 'Verbot für Fahrzeuge über 5,5 t tatsächliches Gewicht', ['Höchstgeschwindigkeit 5,5 km/h', 'Mindestabstand 5,5 m', 'Höhenbegrenzung 5,5 m'], 2, 'Steht oft vor Brücken mit begrenzter Tragkraft.'),
    ('265', 'Verbot für Fahrzeuge über 3,8 m Höhe', ['Verbot für Fahrzeuge über 3,8 m Breite', 'Mindestabstand 3,8 m', 'Verbot für Fahrzeuge über 3,8 t'], 2, 'Die Pfeile oben und unten zeigen: Es geht um die Höhe – etwa vor Unterführungen.'),
    ('264', 'Verbot für Fahrzeuge über 2 m Breite', ['Verbot für Fahrzeuge über 2 m Höhe', 'Mindestabstand 2 m', 'Fahrbahnbreite 2 Meter'], 3, 'Die Pfeile links und rechts zeigen: Es geht um die Breite.'),
    ('276', 'Überholverbot für Kraftfahrzeuge', ['Abstand halten', 'Autobahn-Ende', 'Fahrgemeinschaft-Spur'], 1, 'Mehrspurige Kraftfahrzeuge dürfen hier keine anderen mehrspurigen Kraftfahrzeuge überholen.'),
    ('274.1', 'Beginn einer Tempo-30-Zone', ['Höchstgeschwindigkeit 30 km/h nur bis zur nächsten Kreuzung', 'Ende der Tempo-30-Zone', 'Spielstraße'], 1, 'In der Zone gilt meist „rechts vor links“ und es gibt kaum Ampeln.'),
    ('290.1', 'Beginn eines eingeschränkten Haltverbots für eine Zone', ['Parkzone', 'Absolutes Haltverbot an dieser Stelle', 'Ende des Halteverbots'], 2, 'Innerhalb der Zone gilt das Haltverbot überall – außer auf gekennzeichneten Flächen.'),
    ('310', 'Ortseingang – innerorts gilt 50 km/h', ['Ortsende – ab hier 100 km/h', 'Hinweis auf eine Sehenswürdigkeit', 'Umleitungsstrecke'], 1, 'Die gelbe Ortstafel regelt das Tempo, ein Ortsschild mit grüner oder weißer Farbe wäre nur ein Wegweiser.'),
    ('311', 'Ortsende – innerorts-Regeln enden', ['Ort gesperrt', 'Ortsdurchfahrt verboten', 'Umgehungsstraße'], 1, 'Danach gilt außerorts für Pkw in der Regel 100 km/h.'),
    ('330.1', 'Autobahn', ['Kraftfahrstraße', 'Tunnel', 'Brücke'], 1, 'Auf der Autobahn gilt eine Richtgeschwindigkeit von 130 km/h.'),
    ('331.1', 'Kraftfahrstraße', ['Autobahn', 'Parkplatz für Pkw', 'Autowaschanlage'], 2, 'Nur für Kraftfahrzeuge, die schneller als 60 km/h fahren können.'),
    ('237', 'Radweg (Benutzungspflicht)', ['Fahrradverleih', 'Verbot für Radfahrer', 'Radverkehr kreuzt'], 1, 'Blaue Schilder sind Gebote – Radfahrer müssen diesen Weg benutzen.'),
    ('138', 'Achtung Radverkehr', ['Radweg', 'Fahrradstraße', 'Verbot für Radfahrer'], 2, 'Ein rotes Dreieck warnt – hier kreuzen oder fahren häufig Radfahrer.'),
    ('401', 'Nummer einer Bundesstraße', ['Nummer einer Autobahn', 'Ausfahrt Nummer 3', 'Haltestelle Nummer 3'], 2, 'Autobahnnummern stehen dagegen weiß auf blauem Grund.'),
    ('224', 'Haltestelle (Bus oder Straßenbahn)', ['Hotel', 'Hubschrauberlandeplatz', 'Krankenhaus'], 1, 'Im Bereich von 15 Metern davor und dahinter darf man nicht parken.'),
    ('380', 'Richtgeschwindigkeit 130 km/h', ['Höchstgeschwindigkeit 130 km/h', 'Mindestgeschwindigkeit 130 km/h', 'Ende der Autobahn in 130 m'], 2, 'Die Richtgeschwindigkeit ist eine Empfehlung – kein Limit.'),
    ('605', 'Leitbake – zeigt, auf welcher Seite man vorbeifährt', ['Bahnübergang in 100 m', 'Ende der Autobahn', 'Parkverbot für Lkw'], 2, 'Die Streifen fallen zu der Seite ab, auf der man vorbeifahren soll.'),
]
data = {'Wirtschaft & Recht': [
    {'type': 'mc', 'q': Q, 'correct': c, 'wrong': w, 'image': f'/signs/{sid}.svg', 'level': lv, 'explain': ex}
    for sid, c, w, lv, ex in rows]}
with open(os.path.join(ROOT, 'questions', 'verkehrszeichen.json'), 'w') as f:
    f.write('{\n  "_info": "Bildfragen: Verkehrszeichen. Bilder: public/signs, erzeugt mit tools/gen-signs.py (eigene Nachzeichnungen, amtliche Zeichen sind gemeinfrei).",\n  "Wirtschaft & Recht": [\n')
    f.write(',\n'.join('    ' + json.dumps(x, ensure_ascii=False) for x in data['Wirtschaft & Recht']))
    f.write('\n  ]\n}\n')
print(len(S), 'Zeichen,', len(rows), 'Fragen')
