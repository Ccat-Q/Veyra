import json
import unittest
from unittest.mock import patch

import usage_health as health


def row(**kw):
    return {'model': 'gpt-6.3-astra', 'id': 'child', 'instance': 'one', 'caller': 'private',
            'status': 200, 'stage': 'completed', 'mode': 'delta', 'input': 100000,
            'cache': 3699, 'start': 500, 'body': 'private', **kw}


class Health(unittest.TestCase):
    def test_low_read(self):
        out = health.summarize([row(), row(cache=5000), row(input=32768, cache=0),
                                row(cache=None), row(cache=True), row(input=300, cache=0),
                                row(test=True), row(status=499), row(stage='failed')])
        self.assertEqual(out['delta']['requests'], 6)
        self.assertEqual(out['delta']['measured'], 4)
        self.assertEqual(out['lowCache']['requests'], 2)
        self.assertEqual(out['lowCache']['zeroHits'], 1)
        self.assertAlmostEqual(out['lowCache']['hitRate'], 3699 / (132768 + 3699))

    def test_cliff_explicit_only(self):
        p = row(id='p', mode='full', start=1, input=10, cache=90)
        c = row(parentId='p', input=60, cache=40)
        self.assertEqual(health.summarize([c, p])['chain'],
                         dict(linked=1, compared=1, cliffs=1, cliffInput=60))
        for rows in ([p, row()], [c, p, p], [c, p, c], [c, dict(p, caller='other')],
                     [c, dict(p, instance='two')], [c, dict(p, model='other')],
                     [c, dict(p, start=501)], [c, dict(p, cache=None)], [c, dict(p, cache=89)]):
            self.assertEqual(health.summarize(rows)['chain']['cliffs'], 0)

    def test_trim(self):
        f = row(mode='full', fullReason='tool_history_changed')
        out = health.summarize(dict(f, toolBytesDelta=k) for k in (-3, 0, -200, 77, None, -10**12))
        self.assertEqual(out['historyTrim']['bytesRemoved'], 203)
        self.assertEqual(out['historyTrim']['input'], 200000)

    def test_bursts(self):
        rows = [row(start=k, status=403, model='private') for k in (300001, 1, 200000, 350000, 400000, 800000)]
        rows.extend(row(start=k, status=502) for k in (1, 2))
        out = health.summarize(rows)
        self.assertEqual(out['errorBursts'], [dict(model='other', status=403, start=1, end=400000, requests=5)])
        self.assertNotIn('private', json.dumps(out))

    def test_cancellations_are_not_error_bursts(self):
        for status,stage in [(499,'failed'),(200,'cancelled'),(502,'aborted')]:
            events = [row(status=status,stage=stage,start=i) for i in range(5)]
            self.assertEqual(health.summarize(events)['errorBurstCount'], 0)

    def test_bounds(self):
        with patch.object(health, 'MAX_ROWS', 6), patch.object(health, 'MAX_BURSTS', 1):
            out = health.summarize(row(status=200, stage='failed', start=k*1000000) for k in [0,0,0,1,1,1,2])
            self.assertTrue(out['truncated'])
            self.assertEqual(out['scanned'], 6)
            self.assertEqual(out['errorBurstCount'], 2)
            self.assertEqual(len(out['errorBursts']), 1)
        self.assertIsNone(health.summarize([])['delta']['hitRate'])


if __name__ == '__main__':
    unittest.main()
