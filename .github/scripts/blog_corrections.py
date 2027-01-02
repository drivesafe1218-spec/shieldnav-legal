"""Wording fixes for articles that are already published in HeyCatch.

HeyCatch can only edit an article before it publishes. After that its text is
locked, so a wrong fact or a weak opening
is changed here, on the way into the saved page.
blog_sync.py applies these to the article's HTML on every run.

Each entry is (wrong text, right text) and must match HeyCatch's HTML exactly.
A fix that no longer matches prints a warning and changes nothing.
"""
import re

OLD_AREAS = 'Chicago, Schaumburg, Downers Grove and Hanover Park'
# What the site says ShieldNav covers. Articles written in HeyCatch before the
# last expansion say "21 major U.S. cities"; current_coverage() updates them.
COVERAGE = '33 U.S. cities and counties'
CITIES = COVERAGE + ', including Chicago, New York, Los Angeles and San Francisco'

CORRECTIONS = {
    'parking-garage-tips-chicago-events': [
        ('crime data covers %s, while its' % OLD_AREAS, 'crime data covers %s, while its' % CITIES),
        ('Coverage today includes %s.' % OLD_AREAS, 'Coverage today is %s.' % CITIES),
        ('is limited to %s today.' % OLD_AREAS, 'is limited to %s.' % CITIES),
        ('data covers %s.' % OLD_AREAS, 'data covers %s.' % CITIES),
        ('id="what-about-driving-in-the-covered-suburbs">What about driving in the covered suburbs?',
         'id="what-about-driving-in-other-covered-cities">What about driving in other covered cities?'),
        ('at a Schaumburg concert venue or a Downers Grove shopping lot',
         'at a concert venue in Dallas or a shopping lot in Seattle'),
        ('the same way it does in the city.', 'the same way it does in Chicago.'),
        ('limited to the four covered areas', 'limited to the covered cities'),
        ('limited to those four areas', 'limited to those areas'),
    ],
    'turn-by-turn-navigation-how-it-works': [
        ('pre-drive crime context on iOS,', 'pre-drive crime context on iPhone and Android,'),
        ('runs on iOS and pairs', 'runs on iPhone and Android and pairs'),
        ('ShieldNav is iOS only, so it is a decision for iPhone drivers.', 'ShieldNav runs on iPhone and Android.'),
        ('then ShieldNav Premium at $3.99', 'then the subscription at $3.99'),
        ('covers that planning half on iOS.', 'covers that planning half on iPhone and Android.'),
        ('includes a 7-day trial of Premium, then $3.99', 'includes a 7-day free trial, then the subscription is $3.99'),
    ],
    'read-neighbourhood-crime-map': [
        ('free on iOS with a 7-day trial', 'free to download on iPhone and Android with a 7-day trial'),
        ('is a free download on iOS with', 'is a free download on iPhone and Android with'),
        ('After that, Premium is $3.99', 'After that, the subscription is $3.99'),
        ('Premium costs $3.99', 'the subscription costs $3.99'),
        ('itself is free on iOS, so', 'itself is free on iPhone and Android, so'),
    ],
    # New opening (Zack, 2026-12-31): the answer first, then the takeaways.
    'rush-hour-traffic-chicago': [
        (
            '<h2>Key takeaways</h2>\n'
            "<ul><li>Chicago's weekday rush hour runs roughly 7 to 9 a.m. and 4 to 7 p.m., with the evening peak "
            'stretching longer because departures stagger.</li><li>The Kennedy, Dan Ryan, and Eisenhower '
            'expressways clog first, and the street grid backs up soon after as drivers shift onto arterials like'
            ' Lake Shore Drive.</li><li>Shifting your departure by 15 to 30 minutes often moves you out of the '
            'heaviest window, and for evening plans leaving after 6:30 p.m. usually beats a 5 p.m. '
            'start.</li><li>Congestion has crept into midday and weekend windows, so a 2 p.m. Saturday errand can'
            ' no longer assume empty expressways.</li><li>Check both the route and crime reported around your '
            'destination before you leave, then pick the safest parking spot while you still have '
            'options.</li></ul>\n'
            '<p>Rush hour traffic in Chicago peaks on weekdays from roughly 7 to 9 a.m. and 4 to 7 p.m., with the'
            ' Kennedy, Dan Ryan, and Eisenhower expressways clogging first and the street grid backing up soon '
            "after. If you're driving to evening plans, the worst of it hits between 4 and 6 p.m., so a 6:30 "
            "departure often moves far better than a 5:00 one. Below you'll find corridor-by-corridor timing, how"
            " to read a traffic map before you leave, and how Chicago's peaks stack up against New York, Boston, "
            'and Houston.</p>',
            "<p>Chicago's rush hour runs from about 7 to 9 a.m. and 4 to 7 p.m. on weekdays. Drivers here each lost "
            '112 hours to traffic in 2025, the most of any U.S. city, '
            '<a href="https://inrix.com/press-releases/2025-global-traffic-scorecard-us/">according to INRIX</a>.</p>\n'
            "<p>Some roads clear sooner than others. If you're leaving downtown in the evening, the Kennedy "
            'Expressway is usually at its worst from about 4 to 6:30 p.m. Lake Shore Drive eases up around 6. The '
            '<a href="#which-chicago-expressways-and-corridors-are-worst-during-rush-ho">table below</a> has the '
            'worst hours for each expressway.</p>\n'
            '<p>Most map apps will tell you which route is fastest. They won\'t tell you about the crime reported '
            'along it. <a href="https://shieldnav.com/">ShieldNav</a>, our navigation app, shows you both, so you '
            'can compare your routes before you go.</p>\n'
            '<h2>Key takeaways</h2>\n'
            '<ul><li>The Kennedy, Dan Ryan and Eisenhower expressways back up first. Lake Shore Drive and other '
            'big streets fill up soon after.</li><li>Leaving 15 to 30 minutes earlier or later often gets you out'
            ' of the worst of it.</li><li>The evening rush lasts longer than the morning one, because people '
            'leave work at different times.</li><li>Weekends get busy too, especially Saturday afternoons near '
            'shopping areas.</li></ul>',
        ),
    ],
}

# The same, for an article's title and description. These reach the page, the
# structured data, and every list and "Keep reading" link that shows the title.
HEADING_CORRECTIONS = {
    'read-neighbourhood-crime-map': [
        ('Before Night Drives', 'Before You Drive'),
        ('before driving at night.', 'before you drive.'),
    ],
}


def current_coverage(text):
    """The text with any older coverage count brought up to date."""
    text = re.sub(r'\b(21 (major )?U\.S\. cities|31 U\.S\. cities and counties)\b', COVERAGE, text or '')
    return re.sub(r'\bthose 21 cities\b', 'those areas', text)


def correct_headings(slug, record):
    """Fix the title and description fields of an article or its JSON-LD, in place."""
    for key in ('title', 'headline', 'name', 'meta_description', 'description'):
        if isinstance(record.get(key), str):
            for wrong, right in HEADING_CORRECTIONS.get(slug, ()):
                record[key] = record[key].replace(wrong, right)
            record[key] = current_coverage(record[key])
    return record


def correct(slug, text):
    """The article's HTML with its fixes applied."""
    for wrong, right in CORRECTIONS.get(slug, ()):
        if wrong not in (text or ''):
            print('::warning::blog-sync: %s: a correction no longer matches: "%s"' % (slug, wrong))
            continue
        text = text.replace(wrong, right)
    return current_coverage(text)
