"""Extract the two scoped source tables, without using the legacy model or renderer."""
import json
import re
from html.parser import HTMLParser
from pathlib import Path


class Tables(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables, self.table, self.row, self.cell = [], None, None, None

    def handle_starttag(self, tag, attrs):
        if tag == 'table':
            self.table = []
        elif self.table is not None and tag == 'tr':
            self.row = []
        elif self.row is not None and tag in ('th', 'td'):
            self.cell = []

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag in ('th', 'td') and self.cell is not None:
            self.row.append(re.sub(r'\s+', ' ', ''.join(self.cell)).strip())
            self.cell = None
        elif tag == 'tr' and self.row is not None:
            self.table.append(self.row)
            self.row = None
        elif tag == 'table' and self.table is not None:
            self.tables.append(self.table)
            self.table = None


if __name__ == '__main__':
    parser = Tables()
    parser.feed((Path(__file__).parent / 'sources/ni-rates.html').read_text(encoding='utf-8'))
    assert len(parser.tables) == 2, 'source scope changed: expected exactly two tables'
    assert all(len(t) == 17 and all(len(r) == 4 for r in t) for t in parser.tables)
    print(json.dumps(parser.tables))
