import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from browser_source import choose_source, source_link, timestamp, safe_page_url

def player(name='plasma-browser-integration',title='Episode',url='https://example.com/episode',position=1945523691,status='Paused'):
 return ('org.mpris.MediaPlayer2.'+name, {'PlaybackStatus':status,'Position':position,'Metadata':{'xesam:title':title,'xesam:url':url}})

class Sources(unittest.TestCase):
 def test_time_is_playback_time_not_wall_clock(self):
  s=choose_source([player()]);self.assertEqual(s['timestamp'],'00:32:25');self.assertEqual(s['playback_seconds'],1945.523691)
 def test_unknown_site_keeps_page_link(self):
  self.assertEqual(source_link('https://example.com/episode?a=1',125),'https://example.com/episode?a=1')
 def test_youtube_replaces_existing_time_and_keeps_video(self):
  self.assertEqual(source_link('https://www.youtube.com/watch?v=abc&t=1',125),'https://www.youtube.com/watch?v=abc&t=125')
 def test_youtube_embed_uses_start(self):
  self.assertEqual(source_link('https://www.youtube.com/embed/abc',125),'https://www.youtube.com/embed/abc?start=125')
 def test_missing_timestamp_not_zero(self):
  s=choose_source([player(position=None)]);self.assertEqual(s['timestamp'],'');self.assertIsNone(s['playback_seconds'])
 def test_invalid_timestamps(self):
  for v in [None,-1,float('nan'),float('inf'),True,'23']: self.assertEqual(timestamp(v),'')
 def test_reject_sensitive_or_executable_links(self):
  for u in ['file:///tmp/movie','javascript:alert(1)','https://name:pass@example.com','https://[bad']:
   self.assertEqual(safe_page_url(u),'')
 def test_missing_url_not_invented(self):
  self.assertEqual(choose_source([player(url='')])['page_url'],'')
 def test_playing_beats_unrelated_paused(self):
  self.assertEqual(choose_source([player(title='Old'),player(name='brave',title='Now',status='Playing')])['title'],'Now')
 def test_uses_matching_plasma_url_during_playback_state_change(self):
  native = player(name='brave', title='Browser player', url='', position=861706293, status='Playing')
  plasma = player(title='Episode', position=861706288)
  for _, properties in (native, plasma):
   properties['Metadata']['mpris:length'] = 2555080000
  source = choose_source([native, plasma])
  self.assertEqual(source['page_url'], 'https://example.com/episode')
  self.assertEqual(source['title'], 'Episode')
  self.assertEqual(source['playback_seconds'], 861.706293)

 def test_does_not_use_paused_url_with_different_duration_or_position(self):
  native = player(name='brave', title='Browser player', url='', position=861706293, status='Playing')
  native[1]['Metadata']['mpris:length'] = 2555080000
  for length, position in ((2555080000, 60000000), (2400000000, 861706288), (None, 861706288)):
   with self.subTest(length=length, position=position):
    plasma = player(position=position)
    plasma[1]['Metadata']['mpris:length'] = length
    self.assertEqual(choose_source([native, plasma])['page_url'], '')

 def test_unrelated_active_videos_are_ambiguous(self):
  self.assertIn('unavailable_reason',choose_source([player(name='chrome',title='One',status='Playing'),player(name='brave',title='Two',status='Playing')]))
 def test_enriched_metadata_beats_browser_duplicate(self):
  s=choose_source([player(name='brave',url=''),player()]);self.assertEqual(s['page_url'],'https://example.com/episode')
 def test_non_browser_music_is_ignored(self):
  self.assertEqual(choose_source([player(name='spotify')]),{})
 def test_extension_beats_stale_paused_native_metadata(self):
  s=choose_source([player(name='brave',title='Old page',url=''),player(title='Current page')])
  self.assertEqual(s['title'],'Current page')

if __name__=='__main__':unittest.main()
