"""Builds data/ids/switch2.json, the Switch 2 games that GameTDB doesn't have.

Names and icons: https://github.com/blawar/titledb (US.en.json, GB.en.json, ...)
Box art: https://gamesdb.launchbox-app.com/Metadata.zip

python scripts/build-switch2.py <folder with the titledb files> <Metadata.zip>
"""
import json
import os
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile

OUTPUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'ids', 'switch2.json')
LAUNCHBOX = 'https://images.launchbox-app.com/'
ESHOP = 'https://img-eshop.cdn.nintendo.net/i/'
LANGUAGES = ['US.en', 'GB.en', 'FR.fr', 'DE.de', 'ES.es', 'IT.it', 'JP.ja', 'KR.ko']
# Which box to show first, like the covers of the other consoles
REGIONS = ['Europe', 'United Kingdom', 'World', 'North America', 'United States', None]


def normalize(name):
    """The same as normalizeGameName in src/lib/utils/switchTdb.js"""
    name = unicodedata.normalize('NFKC', re.sub('[©®™]', '', name)).lower()
    name = ''.join(c for c in name if c.isspace() or unicodedata.category(c)[0] in 'LN')
    return re.sub(r'\s+', ' ', name).strip()


def read_titledb(folder):
    games = {}
    for language in LANGUAGES:
        with open(os.path.join(folder, language + '.json'), encoding='utf8') as file:
            titles = json.load(file).values()
        for title in titles:
            title_id = (title.get('id') or '').upper()
            # 04 is Switch 2; updates and DLC don't end with 000
            if not re.fullmatch(r'04[0-9A-F]{11}000', title_id) or not title.get('name') or title.get('isDemo'):
                continue
            icon = title.get('iconUrl') or ''
            game = games.setdefault(title_id, {'name': title['name'].strip(), 'names': []})
            if icon.startswith(ESHOP):
                game.setdefault('icon', icon)
            if title['name'].strip() not in game['names']:
                game['names'].append(title['name'].strip())
    return games


def read_launchbox(filename):
    games, images, names = {}, {}, {}
    with zipfile.ZipFile(filename).open('Metadata.xml') as file:
        root = None
        for event, element in ET.iterparse(file, events=('start', 'end')):
            if root is None:
                root = element
            if event != 'end' or element.tag not in ('Game', 'GameImage', 'GameAlternateName'):
                continue
            key = element.findtext('DatabaseID')
            if element.tag == 'Game':
                if element.findtext('Platform') == 'Nintendo Switch 2':
                    games[key] = element.findtext('Name').strip()
            elif element.tag == 'GameImage':
                if element.findtext('Type') == 'Box - Front':
                    images.setdefault(key, []).append((element.findtext('Region'), element.findtext('FileName')))
            else:
                names.setdefault(key, []).append((element.findtext('AlternateName') or '').strip())
            root.clear()

    def rank(image):
        return REGIONS.index(image[0]) if image[0] in REGIONS else len(REGIONS)

    return {
        key: {
            'name': name,
            'names': [name] + [n for n in names.get(key, []) if n and n != name],
            'box': LAUNCHBOX + min(images[key], key=rank)[1],
        }
        for key, name in games.items()
        if key in images
    }


def main(titledb, metadata):
    games = read_titledb(titledb)
    ids = {}
    for title_id, game in games.items():
        for name in game['names']:
            ids.setdefault(normalize(name), []).append(title_id)

    for key, game in read_launchbox(metadata).items():
        found = {i for name in game['names'] for i in ids.get(normalize(name), [])}
        for title_id in found:
            games[title_id]['box'] = game['box']
        if not found:
            games['LB' + key] = game

    games = {i: g for i, g in games.items() if g.get('box') or g.get('icon')}
    with open(OUTPUT, 'w', encoding='utf8', newline='\n') as file:
        json.dump(dict(sorted(games.items())), file, ensure_ascii=False, indent=1)
        file.write('\n')
    print(len(games), 'games,', sum('box' in g for g in games.values()), 'with box art')


main(*sys.argv[1:])
