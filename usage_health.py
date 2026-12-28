"""Bounded, content-free health counters for merged Veyra row dictionaries."""
from collections import defaultdict
from itertools import islice

MAX_ROWS = 50_000
MAX_BURSTS = 20
WINDOW_MS = 300_000
MIN_BURST = 3
MIN_CONTEXT = 32_768
LOW_READ = 5_000
_MODELS = frozenset(('gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6.3-astra'))


def _number(value, high=10**10):
    return type(value) is int and 0 <= value <= high


def _label(value):
    return type(value) is str and 0 < len(value) <= 128


def _usage(row):
    i, h = row.get('input'), row.get('cache')
    return _number(i) and _number(h) and i + h > 0


def _success(row):
    status = row.get('status')
    return _number(status, 299) and status >= 200 and row.get('stage') == 'completed'


def _tally(group, row):
    group['requests'] += 1
    if _usage(row):
        group['measured'] += 1
        group['input'] += row['input']
        group['cache'] += row['cache']
        group['zeroHits'] += int(row['cache'] == 0)


def _bursts(errors):
    found = []
    for (model, status), times in errors.items():
        times.sort()
        left = 0
        first = last = None
        for right, stamp in enumerate(times):
            while stamp - times[left] > WINDOW_MS:
                left += 1
            if right - left + 1 < MIN_BURST:
                continue
            if first is not None and left > last:
                found.append((last - first + 1, times[last], times[first], model, status))
                first = None
            if first is None:
                first = left
            last = right
        if first is not None:
            found.append((last - first + 1, times[last], times[first], model, status))
    found.sort(reverse=True)
    return len(found), [dict(requests=n, start=start, end=end, model=model, status=status)
                        for n, end, start, model, status in found[:MAX_BURSTS]]


def summarize(rows):
    """Scan at most MAX_ROWS rows plus one lookahead. Times are Unix milliseconds.

    Low cache: completed Delta with >=32 Ki input tokens and <5000 cached.
    Cliff: cache share falls >=50 percentage points from a unique explicit parent.
    Bursts: overlapping five-minute windows with >=3 errors per model/status.
    """
    groups = {key: dict(requests=0, measured=0, input=0, cache=0, zeroHits=0)
              for key in ('delta', 'lowCache', 'historyTrim')}
    trim = groups['historyTrim']
    trim['bytesRemoved'] = 0
    chain = dict(linked=0, compared=0, cliffs=0, cliffInput=0)
    errors = defaultdict(list)
    index = {}
    deltas = []
    scanned = 0
    truncated = False
    for row in islice(rows, MAX_ROWS + 1):
        if scanned == MAX_ROWS:
            truncated = True
            break
        scanned += 1
        if not isinstance(row, dict) or row.get('test'):
            continue
        rid = row.get('id')
        if _label(rid):
            index[rid] = None if rid in index else row
        if not _success(row):
            status, stamp = row.get('status'), row.get('start')
            if not _number(status, 599) or not _number(stamp, 10**14):
                continue
            if status == 499 or row.get('stage') in ('cancelled','aborted'):
                continue
            if status < 400 and row.get('stage') != 'failed':
                continue
            model = row.get('model')
            errors[model if _label(model) and model in _MODELS else 'other', status].append(stamp)
            continue
        if row.get('mode') == 'delta':
            _tally(groups['delta'], row)
            if _usage(row) and row['input'] + row['cache'] >= MIN_CONTEXT and row['cache'] < LOW_READ:
                _tally(groups['lowCache'], row)
            if _label(row.get('parentId')):
                deltas.append(row)
        elif row.get('mode') == 'full' and row.get('fullReason') == 'tool_history_changed':
            change = row.get('toolBytesDelta')
            if type(change) is int and -33554432 <= change < 0:
                _tally(trim, row)
                trim['bytesRemoved'] -= change
    for child in deltas:
        parent = index.get(child['parentId'])
        if not parent or not _success(parent) or not _label(child.get('id')) or index.get(child['id']) is not child:
            continue
        if not all(_number(r.get('start'), 10**14) for r in (child, parent)) or parent['start'] >= child['start']:
            continue
        if not _label(child.get('model')) or any(child.get(k) != parent.get(k) for k in ('model', 'caller', 'instance')):
            continue
        chain['linked'] += 1
        if not (_usage(parent) and _usage(child)):
            continue
        chain['compared'] += 1
        parent_total = parent['input'] + parent['cache']
        child_total = child['input'] + child['cache']
        drop = parent['cache'] * child_total - child['cache'] * parent_total
        if 2 * drop >= parent_total * child_total:
            chain['cliffs'] += 1
            chain['cliffInput'] += child['input']
    for group in groups.values():
        total = group['input'] + group['cache']
        group['hitRate'] = group['cache'] / total if total else None
    count, bursts = _bursts(errors)
    return dict(scanned=scanned, truncated=truncated, chain=chain, errorBursts=bursts,
                errorBurstCount=count, **groups)
