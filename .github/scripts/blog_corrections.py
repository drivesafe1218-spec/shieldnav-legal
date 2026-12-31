"""Wording fixes for articles that are already published in HeyCatch.

HeyCatch can only edit an article before it publishes. After that its text is
locked, so a wrong fact is corrected here, on the way into the saved page.
blog_sync.py applies these to the article's HTML on every run.

Each entry is (wrong text, right text) and must match HeyCatch's HTML exactly.
A fix that no longer matches prints a warning and changes nothing.
"""
OLD_AREAS = 'Chicago, Schaumburg, Downers Grove and Hanover Park'
CITIES = '21 major U.S. cities, including Chicago, New York, Los Angeles and San Francisco'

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
        ('limited to the four covered areas', 'limited to the 21 covered cities'),
        ('limited to those four areas', 'limited to those 21 cities'),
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
}

# The same, for an article's title and description. These reach the page, the
# structured data, and every list and "Keep reading" link that shows the title.
HEADING_CORRECTIONS = {
    'read-neighbourhood-crime-map': [
        ('Before Night Drives', 'Before You Drive'),
        ('before driving at night.', 'before you drive.'),
    ],
}


def correct_headings(slug, record):
    """Fix the title and description fields of an article or its JSON-LD, in place."""
    for key in ('title', 'headline', 'name', 'meta_description', 'description'):
        if isinstance(record.get(key), str):
            for wrong, right in HEADING_CORRECTIONS.get(slug, ()):
                record[key] = record[key].replace(wrong, right)
    return record


def correct(slug, text):
    """The article's HTML with its fixes applied."""
    for wrong, right in CORRECTIONS.get(slug, ()):
        if wrong not in (text or ''):
            print('::warning::blog-sync: %s: a correction no longer matches: "%s"' % (slug, wrong))
            continue
        text = text.replace(wrong, right)
    return text
