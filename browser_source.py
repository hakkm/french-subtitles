"""Read browser video metadata from KDE's existing MPRIS session interface."""
import math
from decimal import Decimal
from urllib.parse import parse_qsl, unquote_plus, urlencode, urlsplit, urlunsplit


def safe_page_url(value):
    if not isinstance(value, str) or len(value) > 8192:
        return ''
    try:
        parts = urlsplit(value)
        if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username or parts.password:
            return ''
        return value
    except ValueError:
        return ''


def timestamp(seconds):
    if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not math.isfinite(seconds) or seconds < 0:
        return ''
    seconds = int(seconds)
    return f'{seconds // 3600:02d}:{seconds // 60 % 60:02d}:{seconds % 60:02d}'


def source_link(url, seconds):
    url = safe_page_url(url)
    if not url or not timestamp(seconds):
        return url
    parts = urlsplit(url)
    # Only add seeking parameters for the supported YouTube URL forms.
    if parts.hostname in ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'):
        if parts.path == '/watch' or parts.hostname == 'youtu.be' or parts.path.startswith(('/shorts/', '/embed/')):
            params = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k not in ('t', 'start')]
            params.append(('start' if parts.path.startswith('/embed/') else 't', str(int(seconds))))
            return urlunsplit(parts._replace(query=urlencode(params)))
    return url


def timestamped_link(url, seconds):
    """Build the URL the layout-6 receiver can store as its video link."""
    if not timestamp(seconds):
        return ''
    url = source_link(url, seconds)
    if not url:
        return ''

    parts = urlsplit(url)
    parameter = '__vts_7c94e2b1_seek_seconds'
    query = [item for item in parts.query.split('&')
             if item and unquote_plus(item.partition('=')[0]) != parameter]
    query.append(f'{parameter}={Decimal(str(abs(seconds))):f}')
    link = urlunsplit(parts._replace(query='&'.join(query)))
    return safe_page_url(link) or url


def choose_source(players):
    candidates = []
    for name, properties in players:
        if properties.get('PlaybackStatus') not in ('Playing', 'Paused'):
            continue
        # This feature records browser videos, never unrelated desktop music players.
        if not any(part in name.lower() for part in ('plasma-browser-integration', 'brave', 'chromium', 'chrome', 'firefox')):
            continue
        metadata = properties.get('Metadata', {})
        title = metadata.get('xesam:title', '')
        url = safe_page_url(metadata.get('xesam:url', ''))
        position = properties.get('Position')
        seconds = position / 1_000_000 if isinstance(position, (int, float)) and not isinstance(position, bool) else None
        if not timestamp(seconds):
            seconds = None
        source = {'title': str(title)[:1000], 'page_url': url, 'playback_seconds': seconds,
                  'timestamp': timestamp(seconds), 'link': source_link(url, seconds), 'player': name}
        candidates.append((properties['PlaybackStatus'] == 'Playing', bool(url),
                           'plasma-browser-integration' in name, source, metadata.get('mpris:length')))
    if not candidates:
        return {}
    # KDE's extension tracks the most recently used browser video and includes its
    # page URL. Native Chromium may keep unrelated, stale metadata alongside it.
    playing = [row for row in candidates if row[0]]
    pool = playing or candidates
    integrated = [row for row in pool if row[2] and row[1]]
    if integrated:
        pool = integrated
    titles = {row[3]['title'] for row in pool if row[3]['title']}
    if len(titles) > 1:
        return {'unavailable_reason': 'Several browser videos are active; source is ambiguous.'}
    _, has_url, is_integrated, source, duration = max(pool, key=lambda row: row[:3])
    position = source['playback_seconds']
    if has_url or is_integrated or len(playing) != 1 or position is None or not isinstance(duration, int) or duration <= 0:
        return source

    # Chromium and Plasma can report different playback states for the same video.
    # Require matching duration and position before borrowing a paused tab's URL.
    matches = [
        other for active, has_page, plasma, other, length in candidates
        if not active and has_page and plasma and isinstance(length, int) and length > 0
        and abs(length - duration) <= 250_000
        and other['playback_seconds'] is not None
        and abs(other['playback_seconds'] - position) <= 1
    ]
    if len(matches) == 1:
        page = matches[0]
        source = {**source, 'page_url': page['page_url'],
                  'title': page['title'] or source['title'],
                  'link': source_link(page['page_url'], position)}
    return source


def capture_source():
    """Best effort; failure must never block the screenshot or a translation."""
    try:
        import gi
        gi.require_version('Gio', '2.0')
        from gi.repository import Gio, GLib
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        names = bus.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus',
                              'org.freedesktop.DBus', 'ListNames', None, None,
                              Gio.DBusCallFlags.NONE, 500, None).unpack()[0]
        players = []
        for name in names:
            if not name.startswith('org.mpris.MediaPlayer2.'):
                continue
            try:
                properties = bus.call_sync(name, '/org/mpris/MediaPlayer2',
                    'org.freedesktop.DBus.Properties', 'GetAll',
                    GLib.Variant('(s)', ('org.mpris.MediaPlayer2.Player',)),
                    None, Gio.DBusCallFlags.NONE, 400, None).unpack()[0]
                players.append((name, properties))
            except GLib.Error:
                continue
        return choose_source(players)
    except Exception:
        return {}
