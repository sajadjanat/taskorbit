"""Private before/after comparison of existing SQLite tables, including blobs."""
import hashlib, json, sqlite3, sys
from pathlib import Path

def manifest(database, reference=None):
    db = sqlite3.connect(Path(database).resolve().as_uri() + '?mode=ro', uri=True)
    assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    assert not db.execute('PRAGMA foreign_key_check').fetchall()
    tables = reference or {row[0]: None for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
    result = {}
    for table, baseline in tables.items():
        columns = baseline['columns'] if baseline else [row[1] for row in db.execute(f'PRAGMA table_info("{table}")')]
        names = ','.join('"' + c.replace('"','""') + '"' for c in columns)
        rows = []
        for row in db.execute(f'SELECT {names} FROM "{table}"'):
            values = [{'blob': hashlib.sha256(v).hexdigest(), 'bytes': len(v)} if isinstance(v, bytes) else v for v in row]
            rows.append(json.dumps(values, ensure_ascii=True, separators=(',',':')))
        result[table] = {'columns': columns, 'count': len(rows), 'sha256': hashlib.sha256('\n'.join(sorted(rows)).encode()).hexdigest()}
    db.close()
    return result

if __name__ == '__main__':
    database, report = sys.argv[1:3]
    if '--verify' in sys.argv:
        previous = json.loads(Path(report).read_text())
        current = manifest(database, previous)
        assert previous == current, 'Existing data changed: ' + ','.join(t for t in previous if previous[t] != current[t])
        print(json.dumps({'integrity':'ok', 'preserved_tables':len(current), 'counts':{t:v['count'] for t,v in current.items() if t in ['users','projects','tasks','comments','attachments','plane_migration_records','plane_migration_files']}}))
    else:
        result = manifest(database)
        Path(report).write_text(json.dumps(result, indent=2))
        print(json.dumps({'integrity':'ok', 'snapshot_tables':len(result)}))
