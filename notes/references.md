# References

The references Joseph kept (Dec 21, 2026: all of Claude's picks). Look here before
designing or researching something new. The full list of 40, with Keep / Skip,
notes and a form to add links, is the private "Koala Mode references" page:
https://claude.ai/artifact/WAe9FT2GyUCMjDTnGw1kXk. That page is the live
version; this file is a snapshot of the kept ones.

## Workout science
- [ACSM strength training guidelines](https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823) (Position stand, 2026): Pools 137 systematic reviews. For strength: 80% of max or heavier, 2 to 3 sets a session. For size: at least 10 sets per muscle a week. Going to failure and periodizing made no consistent difference. **For Koala Mode:** The main rulebook for program defaults. It is cooler on periodization than the older studies the Program tab was built on.
- [How many weekly sets are enough](https://sportrxiv.org/index.php/server/preprint/download/460/967/908) (Pelland et al., 2024 preprint): Size keeps rising with weekly sets, by less each time. Strength levels off after a handful of sets per lift. **For Koala Mode:** Backs a sets-per-muscle view or a gentle "enough for this week" hint.
- [How close to failure to train](https://rke.abertay.ac.uk/en/publications/exploring-the-dose-response-relationship-between-estimated-resist/) (Robinson et al., 2024, Sports Medicine): Stopping short of failure barely affects strength. For size, sets closer to failure grew more muscle. **For Koala Mode:** Helps decide what the Warmup / Working / Max chips should mean, or whether to add reps in reserve.
- [How long to rest between sets](https://www.frontiersin.org/articles/10.3389/fspor.2024.1429789/full) (Singer et al., 2024, Frontiers): For muscle size, resting over 60 seconds helps a little. Past about 90 seconds there was no clear extra benefit. **For Koala Mode:** A source for rest timer defaults. The current 2:00 clears that bar.
- [Stronger By Science on volume](https://www.strongerbyscience.com/volume/) (Greg Nuckols, 2025): A long, readable argument that more weekly work usually means more strength too. It disagrees with how people read the weekly sets paper above. **For Koala Mode:** The plain-English option when you don't want to read a study.

## Workout apps
- [Strong](https://apps.apple.com/app/strong/id464254577) (App Store): A barbell-first logbook that sells itself on having the simplest interface. Warm-up and plate calculators. **For Koala Mode:** The benchmark for fast, quiet logging.
- [Hevy](https://www.hevyapp.com/features/workout-settings/) (Workout settings tour): Keep the screen awake, warm-up sets by percentage, live PR alerts, effort per set, a timer for planks. **For Koala Mode:** A checklist of the small gym-floor options lifters expect.
- [MacroFactor Workouts](https://macrofactor.com/workouts/) (Product page): Adjusts your weights and reps by rules, saves equipment per gym, and marks PRs on its charts. **For Koala Mode:** Good for PRs on charts and swapping an exercise mid-workout.
- [Liftosaur](https://github.com/astashov/liftosaur) (Open source code): A web app wrapped for iPhone and Android, with programs like 5/3/1 that adjust themselves. **For Koala Mode:** The closest setup to Koala Mode's own App Store plan. Its AGPL license means learn from it, don't copy the code.
- [Gentler Streak](https://developer.apple.com/news/?id=3m0ht22s) (Apple, Behind the Design): A fitness app that suggests and encourages instead of pushing. Simple charts, and a heart mascot called Yorhart. **For Koala Mode:** How a mascot can carry the tone of a fitness app, including on rest days.

## Food and nutrition
- [How the food apps compare, and what fits here](https://claude.ai/artifact/YRdgBrgb8c9s35VugjBQF1) (our own report, Dec 2026): What people like and complain about in food logging apps, with sources. **For Koala Mode:** Why Add Food leads with your own foods and one line, not a search box.
- [Cronometer: features, screens, what people say](https://claude.ai/artifact/XdZ94ctUw1Bma1h3HYKFy8) (our own report, Dec 2026): Every way it logs food, free and paid. **For Koala Mode:** Where the list on Add Food comes from; next in line are copying a meal, usual meals and cooked weight for recipes.
- [USDA FoodData Central](https://fdc.nal.usda.gov/) (US government, free to use): Lab-measured numbers for thousands of plain foods. **For Koala Mode:** Where the numbers in `food-presets.js` come from. Its free lookup also covers packaged foods, for a later online search.

## App design
- [Apple's iPhone design guide](https://developer.apple.com/design/human-interface-guidelines/designing-for-ios) (Apple): Fewer controls on screen, actions within thumb reach, support for Dark Mode and larger text. **For Koala Mode:** The standard to check against before the App Store launch.
- [Apple on charts](https://developer.apple.com/design/human-interface-guidelines/charting-data) (Apple): Keep charts simple, lead with a headline, and let people tap for detail. **For Koala Mode:** Matches the "up 19 lb since Oct 12" line. Use it for any new chart.
- [Refactoring UI](https://refactoringui.com/) (Book, from $99, two free chapters): Design explained for developers in about 50 short chapters: hierarchy, spacing, color, text. **For Koala Mode:** The best single read on making plain screens look designed. Start with the free chapters.
- [7 practical animation tips](https://emilkowal.ski/ui/7-practical-animation-tips) (Emil Kowalski): Shrink buttons slightly on press, keep motion fast, and grow menus from where you tapped. **For Koala Mode:** Small touches that would make taps feel more like a native app.
- [7 signs of a vibe-coded look](https://www.thefountaininstitute.com/blog/signs-vibe-coded-ui) (Fountain Institute): Neon palettes, glowing dark mode, emoji icons, purple gradients, cards inside cards, side stripes, meaningless dots. **For Koala Mode:** A checklist to run any new screen through.
- [Mobbin fitness apps](https://mobbin.com/explore/mobile/app-categories/health-fitness) (Screenshot library, sign-up needed): Screens from 18 fitness apps, including Hevy, Strava, WHOOP, Ladder and Nike Run Club. **For Koala Mode:** The place to look first when you want to see how others solved a screen.

## Art style
- [Duolingo's shape language](https://blog.duolingo.com/shape-language-duolingos-art-style/) (Duolingo blog): Few, rounded shapes, only the details you need, and key features exaggerated for humor. **For Koala Mode:** Rules you could reuse to redraw the koala: big ears, big nose, little else.
- [Bears Gratitude](https://developer.apple.com/news/?id=i74v3f4r) (Apple, Behind the Design): A tiny team drew hundreds of simple bears first, then built the app around them. **For Koala Mode:** The closest match to a hand-drawn koala app.
- [(Not Boring) Habits](https://developer.apple.com/news/?id=9ab1g4r3) (Apple, Behind the Design): Puts all the fun into one moment, the checkbox, and keeps everything else standard. **For Koala Mode:** A model for making Log Set or a PR the one showy moment.
- [Headspace's rebrand](https://itsnicethat.com/articles/italic-studio-headspace-graphic-design-project-250424) (It's Nice That): Kept the orange smiley, but its faces now show stress and sadness too. A custom typeface echoes the smile. **For Koala Mode:** Ideas for giving one simple koala face several moods.
- [Mailchimp's rough drawings](https://wearecollins.com/work/mailchimp) (COLLINS case study): Raw, imperfect drawings on purpose, held together by one strong yellow. **For Koala Mode:** Shows how rough sketches and one main color can still look professional.
- [iOS Icon Gallery](https://www.iosicongallery.com/) (Gallery): A hand-picked collection of well-made iPhone app icons. **For Koala Mode:** Compare the koala icon with the best before the App Store launch.
