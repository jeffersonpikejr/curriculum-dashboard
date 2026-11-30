// @ts-check
// ── CONCEPT CARDS ──
// A hand-written starter deck of the load-bearing ideas in the curriculum's
// readings. Unlike the generated cards in recall.js (whose answers are copied
// from data.js), these state facts about the world, so each one is kept to
// what its named source says and was fact-checked before shipping. Edit
// freely: ids are permanent keys into P.srs, so change a card's text, never
// its id; delete a line to retire a card.
//
// Row: [id, topic id, plan week ('m-Ww', month 0 = May 2026), source, question, answer]
// The source names what the card tests (js/game/sources.js maps it to a
// source in "What you've read"): the card is dealt once that source is on.
// In an answer, '\n' breaks a line and a line starting '• ' is a list item.

/** @type {ReadonlyArray<readonly [string, number, string, string, string, string]>} */
export const SEED_CARDS = Object.freeze([
  // ── #7 Memory ──
  ['loci', 7, '0-W1', 'Memory Craft', 'What is the method of loci?', 'Placing vivid images of what you want to remember at fixed points along a familiar route, then recalling them by walking the route in your mind.'],
  ['lukasa', 7, '0-W1', 'Memory Craft', 'What is a lukasa?', 'A hand-held memory board of the Luba people of Central Africa: beads and shells on carved wood, each position cueing part of an oral history.'],
  ['songlines', 7, '0-W1', 'Memory Craft', 'What are songlines?', 'Aboriginal Australian paths across the landscape whose sequence of places, sung in order, stores navigation, law and knowledge.'],
  ['retrieval-practice', 7, '0-W3', 'Make It Stick', 'What is retrieval practice, and why does it beat rereading?', 'Pulling an answer out of memory rather than looking at it again. The act of recall itself strengthens the memory (the testing effect); rereading mostly builds familiarity.'],
  ['spacing', 7, '0-W3', 'Make It Stick', 'What is the spacing effect?', 'The same amount of practice spread over time produces longer-lasting memory than the same practice massed into one sitting.'],
  ['interleaving', 7, '0-W3', 'Make It Stick', 'What is interleaving?', 'Mixing different kinds of problems or topics within one practice session instead of finishing one kind before starting the next. It feels slower and transfers better.'],
  ['desirable-difficulty', 7, '0-W3', 'Make It Stick', 'What is a "desirable difficulty"?', 'Elizabeth and Robert Bjork\'s term for an obstacle that slows learning now and improves retention later: spacing, interleaving, testing, generating an answer before being shown it.'],
  ['fluency-illusion', 7, '0-W3', 'Make It Stick', 'What is the illusion of knowing (fluency illusion)?', 'Mistaking how easily a text reads, after rereading it, for having mastered what it says.'],
  ['elaboration', 7, '0-W3', 'Make It Stick', 'What is elaboration?', 'Explaining new material in your own words and connecting it to what you already know. More connections, more ways back to it.'],
  ['generation', 7, '0-W3', 'Make It Stick', 'What is the generation effect?', 'Trying to produce an answer before you are shown it makes the answer stick better, even when your attempt was wrong.'],
  ['chunking', 7, '0-W3', 'Chess pattern literature', 'What is chunking?', 'Grouping separate items into one meaningful unit, so that it takes a single slot in working memory. It is how a chess master sees a position as a few patterns rather than many pieces.'],
  ['minimum-information', 7, '0-W1', 'SuperMemo 20 Rules', 'What is the minimum information principle?', 'Make each card as simple as it can be: one fact, one short answer. Simple items are recalled the same way each time and are easier to schedule.'],
  ['rule-understand', 7, '0-W1', 'SuperMemo 20 Rules', 'What are the first two of Wozniak\'s twenty rules?', '1. Do not learn if you do not understand.\n2. Learn before you memorize: build the overall picture first.'],
  ['fsrs-dsr', 7, '0-W1', 'Anki Manual (FSRS)', 'FSRS models each card\'s memory with three variables. Which?', '• Difficulty: how hard the card is for you\n• Stability: how long the memory lasts\n• Retrievability: the chance you can recall it right now'],
  ['fsrs-stability', 7, '0-W1', 'Anki Manual (FSRS)', 'In FSRS, what does a stability of 30 days mean?', 'Thirty days after a review, your chance of recalling the card has fallen from 100% to 90%.'],

  // ── #2 Drug development ──
  ['rnpv', 2, '0-W3', 'Stewart, Allison & Johnson (2001)', 'How is rNPV calculated?', 'Multiply each future cash flow (cost or revenue) by the probability of reaching it, discount each to today, and add them up.'],
  ['rnpv-why', 2, '0-W3', 'Stewart, Allison & Johnson (2001)', 'Why risk-adjust the cash flows instead of just raising the discount rate?', 'It keeps two things apart. Development risk changes stage by stage and goes into the probabilities; the discount rate carries only the time value of money and the cost of capital (Stewart uses 20%, independent of R&D risk).'],
  ['adaptive-definition', 2, '0-W1', 'FDA Adaptive Designs Guidance (2019)', 'How does FDA define an adaptive design?', 'A clinical trial design that allows for prospectively planned modifications to one or more aspects of the design based on accumulating data from subjects in the trial.'],
  ['adaptive-types', 2, '0-W1', 'FDA Adaptive Designs Guidance (2019)', 'Name five kinds of adaptation the FDA guidance covers.', '• Group sequential stopping (efficacy or futility)\n• Sample size re-estimation\n• Adaptive enrichment of the population\n• Treatment arm or dose selection\n• Adaptive randomization\n(also: endpoint selection)'],
  ['adaptive-principles', 2, '0-W1', 'FDA Adaptive Designs Guidance (2019)', 'What four principles must an adaptive design satisfy?', '• Control the chance of erroneous conclusions (Type I error)\n• Estimate treatment effects reliably\n• Pre-specify the details of the design\n• Maintain trial integrity (limit access to interim results)'],
  ['trial-definition', 2, '0-W4', 'Friedman ch. 1', 'How does Friedman define a clinical trial?', 'A prospective study comparing the effect and value of intervention(s) against a control in human beings.'],
  ['phases', 2, '0-W4', 'Friedman ch. 1', 'What does each clinical phase, I to IV, set out to learn?', '• I: safety, tolerability, pharmacokinetics, dose\n• II: early evidence of activity; dose and regimen\n• III: confirm efficacy and safety against a control\n• IV: long-term and rare effects after approval'],
  ['primary-question', 2, '1-W1', 'Friedman ch. 3', 'What makes a question the primary question of a trial?', 'It is the one the investigators most want answered and the trial is able to answer. It is stated in advance, and the sample size is calculated from it.'],
  ['randomization-why', 2, '1-W2', 'Friedman ch. 5', 'What three things does randomization buy?', '• Removes bias in who gets which treatment\n• Tends to balance prognostic factors, known and unknown\n• Guarantees the validity of the statistical tests'],
  ['itt', 2, '1-W2', 'Friedman', 'What is intention-to-treat analysis?', 'Analysing every participant in the group they were randomized to, whether or not they took the treatment, so that the comparison randomization created is preserved.'],
  ['type-errors', 2, '1-W4', 'Friedman ch. 8', 'Type I error, Type II error, power: define each.', '• Type I (α): concluding there is an effect when there is none\n• Type II (β): missing an effect that is real\n• Power = 1 − β: the chance of detecting a real effect'],
  ['sample-size-drivers', 2, '1-W4', 'Friedman ch. 8', 'What makes the required sample size go up?', 'A smaller effect to detect, more variable outcomes (or a lower event rate), a stricter α, and higher power.'],
  ['nda-pathways', 2, '3-W1', 'RAPS ch. 3', '505(b)(1), 505(b)(2), 505(j): what is each?', '• 505(b)(1): full NDA resting on the sponsor\'s own studies\n• 505(b)(2): NDA that relies in part on data the sponsor does not own (literature, FDA\'s prior findings)\n• 505(j): ANDA, a generic shown to be bioequivalent'],
  ['expedited', 2, '3-W1', 'RAPS ch. 3', 'Name FDA\'s four classic expedited programs for serious conditions.', '• Fast Track\n• Breakthrough Therapy\n• Accelerated Approval\n• Priority Review\n(RMAT designation, for regenerative medicine, was added in 2016. Only Accelerated Approval is an approval pathway; the others are designations.)'],
  ['accelerated-approval', 2, '3-W1', 'RAPS ch. 3', 'What is Accelerated Approval based on, and what does it oblige?', 'Approval on a surrogate or intermediate endpoint reasonably likely to predict clinical benefit. The sponsor must then confirm the benefit in post-approval trials.'],
  ['breakthrough', 2, '3-W1', 'RAPS ch. 3', 'What evidence does Breakthrough Therapy designation require?', 'Preliminary clinical evidence that the drug may be a substantial improvement over available therapy on a clinically significant endpoint.'],
  ['priority-review', 2, '3-W1', 'RAPS ch. 3', 'Priority vs standard review: what are the FDA goal dates?', 'Priority: action within 6 months. Standard: 10 months. (For a new molecular entity, the clock starts at the 60-day filing date.)'],
  ['exclusivity', 2, '3-W2', 'RAPS ch. 17', 'US regulatory exclusivity: how long for a new chemical entity, an orphan drug, a new biologic?', '• New chemical entity: 5 years\n• Orphan drug: 7 years\n• Biologic (reference product): 12 years\n(pediatric studies add 6 months)'],
  ['meeting-types', 2, '3-W1', 'RAPS ch. 4', 'FDA formal meetings: what are Type A, B and C for?', '• Type A: to get a stalled program moving (clinical hold, dispute resolution)\n• Type B: milestone meetings (pre-IND, pre-NDA/BLA; end-of-phase meetings are "Type B (EOP)")\n• Type C: any other development meeting\n(PDUFA VII added Type D, for one or two narrow issues, and INTERACT, before an IND)'],
  ['coa-types', 2, '1-W4', 'FDA PRO/COA guidance', 'Name the four types of clinical outcome assessment.', '• PRO: patient-reported\n• ClinRO: clinician-reported\n• ObsRO: observer-reported\n• PerfO: performance outcome'],
  ['patisiran', 2, '2-W1', 'Alnylam patisiran FDA review', 'Patisiran: mechanism, pivotal trial, primary endpoint, first approved indication?', '• An siRNA in a lipid nanoparticle that silences TTR production in the liver\n• APOLLO (Phase 3)\n• mNIS+7 at 18 months\n• Polyneuropathy of hereditary ATTR amyloidosis in adults (FDA, 2018)'],
  ['attr-classes', 2, '4-W3', 'ATTR-CM landscape (Evaluate, Cortellis)', 'ATTR therapies: what do stabilizers and silencers each do?', '• Stabilizers (tafamidis, acoramidis) bind the TTR tetramer so it does not fall apart into amyloid-forming monomers.\n• Silencers (patisiran, vutrisiran, eplontersen) cut the liver\'s production of TTR.'],
  ['deal-terms', 2, '3-W3', 'Bogdan & Villiger', 'Name the main economic terms of a licensing deal.', '• Upfront payment\n• Milestones: development, regulatory, sales\n• Royalties on net sales, often tiered\n(also: equity, R&D funding, options, co-promotion rights)'],
  ['real-options', 2, '3-W1', 'Bogdan & Villiger', 'What does real-options valuation capture that a static rNPV does not?', 'The value of management\'s freedom to act on new information: abandon after bad data, expand or accelerate after good data.'],

  // ── #1 Greatness · #9 Classics ──
  ['kind-wicked', 1, '3-W1', 'Range (Epstein)', 'Kind vs wicked learning environments: what is the difference?', 'Kind: patterns repeat and feedback is fast and accurate (chess, golf). Wicked: rules are unclear or shifting and feedback is delayed or misleading. Early specialization pays in kind ones.'],
  ['sampling-period', 1, '3-W1', 'Range (Epstein)', 'What is a sampling period?', 'An early stretch of trying many activities before committing to one. Epstein argues late specializers gain breadth and a better match (Roger Federer, against Tiger Woods).'],
  ['seneca-imagination', 9, '2-W1', 'Seneca, Letter 13', 'Complete Seneca: "We suffer more often in ___ than in ___."', 'In imagination than in reality.'],
  ['seneca-time', 9, '2-W1', 'Seneca, Letter 1', 'What does Seneca tell Lucilius about time in the first letter?', 'It is the one thing that is truly ours, and we let it be taken or slip away. Hold every hour in your grasp: lay hold of today and you will depend less on tomorrow.'],
  ['feared-loved', 9, '2-W4', 'The Prince, ch. 17', 'Machiavelli: is it better to be loved or feared?', 'Best to be both. If you must choose, it is safer to be feared than loved, so long as you avoid being hated.'],
  ['fortune', 9, '2-W4', 'The Prince, ch. 25', 'How much of human affairs does Machiavelli give to fortune?', 'About half. Fortune decides half of what we do and leaves the other half, or close to it, to us. He compares her to a river that can be banked before it floods.'],
  ['lion-fox', 9, '2-W4', 'The Prince, ch. 18', 'Why must a prince be both a fox and a lion?', 'The lion cannot protect himself from traps and the fox cannot defend himself from wolves. Be a fox to recognize traps and a lion to frighten wolves.'],
  ['plutarch-lives', 9, '3-W3', 'Plutarch, Life of Alexander', 'What does Plutarch say he is writing, and how are the Parallel Lives built?', '"Not histories, but lives": character shows in a small thing, a phrase or a jest, more than in battles. He pairs a Greek with a Roman, such as Alexander with Caesar.'],
  ['master-slave', 9, '4-W2', 'Genealogy of Morals, First Essay', 'Nietzsche: master morality vs slave morality?', 'Master morality starts from "good" (noble, strong) and calls the rest "bad". Slave morality starts from ressentiment: it names the powerful "evil" and makes its own weakness "good".'],
  ['genealogy-essays', 9, '4-W2', 'Genealogy of Morals', 'What are the three essays of the Genealogy about?', '1. "Good and evil", "good and bad"\n2. Guilt, bad conscience and the like\n3. What ascetic ideals mean'],
  ['iliad-opening', 9, '5-W1', 'The Iliad', 'What is the first word, and so the subject, of the Iliad?', 'Rage (mēnin, from mēnis): the anger of Achilles, and the deaths it brings on the Achaeans.'],
  ['karamazov', 9, '6-W2', 'The Brothers Karamazov', 'Name the Karamazov brothers. Who tells "The Grand Inquisitor"?', 'Dmitri, Ivan and Alyosha, with Smerdyakov as the likely illegitimate fourth. Ivan tells the Grand Inquisitor to Alyosha.'],
  ['montaigne', 9, '8-W1', 'Montaigne, Essays', 'What does "essai" mean, and what was Montaigne\'s motto?', 'An attempt or trial. His motto was "Que sais-je?": what do I know?'],

  // ── #6 Fiction ──
  ['inciting-incident', 6, '1-W1', 'Story (McKee)', 'What does the inciting incident do?', 'It radically upsets the balance of forces in the protagonist\'s life and sets off the desire to restore it.'],
  ['five-part', 6, '1-W1', 'Story (McKee)', 'McKee\'s five-part design of a story?', '1. Inciting incident\n2. Progressive complications\n3. Crisis\n4. Climax\n5. Resolution'],
  ['story-units', 6, '1-W1', 'Story (McKee)', 'McKee\'s units of story, smallest to largest?', 'Beat, scene, sequence, act, story.'],
  ['the-gap', 6, '1-W3', 'Story (McKee)', 'What is "the gap" in McKee?', 'The space that opens between what a character expects when acting and what actually happens. Story lives in that gap.'],
  ['monomyth', 6, '3-W1', 'Campbell, The Hero with a Thousand Faces', 'The three stages of Campbell\'s monomyth?', 'Departure (separation), initiation, return.'],
  ['king-rewrite', 6, '4-W3', 'On Writing (King)', 'King\'s rewriting formula?', 'Second draft = first draft minus 10%.'],
  ['king-adverbs', 6, '4-W3', 'On Writing (King)', 'What does King say the road to hell is paved with?', 'Adverbs.'],

  // ── #3 Health ──
  ['four-horsemen', 3, '0-W3', 'Outlive (Attia)', 'Attia\'s "four horsemen" of chronic disease?', '• Cardiovascular disease\n• Cancer\n• Neurodegenerative disease\n• Metabolic dysfunction (type 2 diabetes and its relatives)'],
  ['zone-2', 3, '0-W3', 'Outlive (Attia)', 'How does Attia define zone 2?', 'The highest steady effort you can hold while keeping blood lactate under about 2 mmol/L. In practice: you can still talk in full sentences, but you would rather not.'],
  ['vo2max', 3, '0-W3', 'Outlive (Attia)', 'What is VO2max, and why does Attia weight it so heavily?', 'The maximum rate at which the body can take up and use oxygen. It is among the strongest predictors of all-cause mortality he cites.'],
  ['max-tension', 3, '2-W1', 'Science & Practice of Strength Training', 'Zatsiorsky\'s three ways to achieve maximal muscular tension?', '• Maximal effort: lift a maximal load\n• Repeated effort: lift a submaximal load to failure\n• Dynamic effort: lift a submaximal load as fast as possible\n(The submaximal effort method is repeated effort stopped short of failure.)'],
  ['apob', 3, '3-W1', 'Outlive (Attia)', 'Why does Attia prefer apoB to LDL-C?', 'Each atherogenic particle carries one apoB molecule, so apoB counts the particles that can enter the artery wall. LDL-C measures only the cholesterol they carry.'],
  ['two-process', 3, '6-W1', 'Why We Sleep (Walker)', 'What two processes govern when you sleep?', '• Process S: sleep pressure, adenosine building up the longer you are awake\n• Process C: the roughly 24-hour circadian rhythm'],
  ['caffeine', 3, '6-W1', 'Why We Sleep (Walker)', 'How does caffeine keep you awake, and what is its half-life?', 'It blocks adenosine receptors, so sleep pressure goes unfelt. Half-life is about 5 to 7 hours on average.'],

  // ── #4 Preparedness ──
  ['water-rule', 4, '1-W1', 'FEMA Ready.gov', 'How much water does FEMA say to store?', 'At least one gallon per person per day, for several days (drinking and sanitation).'],
  ['march', 4, '4-W1', 'TCCC Guidelines', 'What does MARCH stand for?', 'Massive hemorrhage, Airway, Respiration, Circulation, Hypothermia / Head injury.'],
  ['tccc-phases', 4, '4-W1', 'TCCC Guidelines', 'The three phases of TCCC?', 'Care under fire, tactical field care, tactical evacuation care.'],
  ['stop-the-bleed', 4, '4-W1', 'Stop the Bleed', 'The ABCs of bleeding control?', '• Alert: call 911\n• Bleeding: find the source\n• Compress: direct pressure, wound packing, or a tourniquet'],
  ['tourniquet', 4, '4-W1', 'Stop the Bleed', 'Where does a limb tourniquet go?', 'Two to three inches above the wound, never over a joint. Tighten until the bleeding stops, and note the time.'],

  // ── #5 Strategy ──
  ['mearsheimer-five', 5, '1-W1', 'Tragedy of Great Power Politics', 'Mearsheimer\'s five bedrock assumptions?', '• The international system is anarchic\n• Great powers have some offensive military capability\n• No state can be certain of another\'s intentions\n• Survival is the primary goal\n• States are rational actors'],
  ['offensive-realism', 5, '1-W1', 'Tragedy of Great Power Politics', 'What does offensive realism say great powers want?', 'To maximize their share of world power, with regional hegemony as the goal, because in anarchy more power is the surest route to survival.'],
  ['stopping-power', 5, '1-W1', 'Tragedy of Great Power Politics', 'What is "the stopping power of water"?', 'Large bodies of water sharply limit the reach of land armies, which is why no state can be a global hegemon, only a regional one.'],
  ['buck-passing', 5, '1-W1', 'Tragedy of Great Power Politics', 'Balancing vs buck-passing?', 'Balancing: taking on the burden of checking an aggressor yourself. Buck-passing: getting another state to do it while you stay on the sidelines.'],
  ['brier', 5, '3-W1', 'Superforecasting (Tetlock)', 'What is a Brier score?', 'The squared error between your probability forecasts and what happened. In Tetlock\'s version 0 is perfect, 0.5 is what hedging at 50/50 earns, and 2.0 is perfectly wrong.'],
  ['outside-view', 5, '3-W1', 'Superforecasting (Tetlock)', 'Outside view vs inside view: which comes first?', 'The outside view: start from the base rate for cases of this kind, then adjust for the particulars of this one.'],
  ['fox-hedgehog', 5, '3-W1', 'Superforecasting (Tetlock)', 'Foxes vs hedgehogs: who forecasts better?', 'Foxes. They know many small things and combine perspectives; hedgehogs explain everything through one big idea and are more confident and less accurate.'],
  ['resulting', 5, '4-W1', 'Thinking in Bets (Duke)', 'What is "resulting"?', 'Judging the quality of a decision by the quality of its outcome.'],
  ['premortem', 5, '4-W1', 'Thinking in Bets (Duke)', 'How do you run a pre-mortem?', 'Imagine the plan has already failed, then work backward and list the reasons why. (Gary Klein\'s technique.)'],
  ['bayes', 5, '4-W3', 'Bayes primer', 'State Bayes\' theorem.', 'P(H | E) = P(E | H) × P(H) / P(E)\nPosterior = likelihood × prior, divided by the probability of the evidence.'],
  ['loss-aversion', 5, '5-W1', 'Kahneman & Tversky', 'What is loss aversion?', 'A loss hurts more than an equal gain pleases, by roughly a factor of two. Outcomes are judged as gains and losses from a reference point, not as final wealth.'],
  ['thucydides-trap', 5, '1-W1', 'Destined for War (Allison)', 'What is the Thucydides Trap?', 'Graham Allison\'s term for the danger of war when a rising power threatens to displace a ruling one, as Athens did Sparta.'],

  // ── #8 Food ──
  ['sfah', 8, '0-W1', 'Salt, Fat, Acid, Heat', 'What does each of Nosrat\'s four elements do?', '• Salt enhances flavor\n• Fat carries flavor and makes texture\n• Acid balances and brightens\n• Heat determines texture'],
  ['mother-sauces', 8, '1-W1', 'The Food Lab · French technique', 'Name the five mother sauces.', 'Béchamel, velouté, espagnole, hollandaise, tomato.'],
  ['brunoise', 8, '0-W1', 'The Food Lab · knife skills', 'Brunoise and julienne: what are they?', 'Brunoise: a fine dice of about 3 mm (1/8 inch). Julienne: thin matchsticks about 3 mm wide and 5 cm long.'],
  ['maillard', 8, '0-W1', 'The Food Lab', 'What is the Maillard reaction?', 'Browning from amino acids reacting with reducing sugars under heat, taking off around 150 °C (300 °F). It needs a dry surface, which is why wet food steams instead of browning.'],
  ['roux', 8, '1-W1', 'The Food Lab · French technique', 'What is a roux, and which mother sauces start with one?', 'Flour cooked in fat, roughly equal parts by weight. Béchamel, velouté and espagnole are built on it. (Escoffier\'s classical tomato sauce was roux-thickened too; modern versions reduce instead. Hollandaise is an emulsion.)'],
  ['mise', 8, '0-W1', 'The Food Lab · knife skills', 'What is mise en place?', '"Putting in place": every ingredient measured, cut and within reach before the cooking starts.'],

  // ── #10 Non-fiction ──
  ['zinsser-clutter', 10, '6-W1', 'On Writing Well (Zinsser)', 'What does Zinsser call the disease of American writing?', 'Clutter. The cure is to strip every sentence to its cleanest components.'],
  ['zinsser-four', 10, '6-W1', 'On Writing Well (Zinsser)', 'Zinsser\'s four principles?', 'Clarity, simplicity, brevity, humanity.'],
  ['mcphee-structure', 10, '7-W1', 'Draft No. 4 (McPhee)', 'When does McPhee settle the structure of a piece?', 'Before he drafts the body. He writes a lead first, then fixes the structure by sorting his coded notes, and only then writes, one section\'s notes at a time.'],
  ['orwell-rules', 10, '8-W1', 'Politics and the English Language', 'Orwell\'s six rules?', '1. Never use a figure of speech you are used to seeing in print\n2. Never use a long word where a short one will do\n3. If a word can be cut, cut it\n4. Never use the passive where you can use the active\n5. Never use jargon or a foreign phrase if an everyday English word exists\n6. Break any of these rules sooner than say anything outright barbarous'],
]);
