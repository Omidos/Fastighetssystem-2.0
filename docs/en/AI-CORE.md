# Property Assistant — the local AI core (English summary)

Swedish primary document: [../AI-MOTOR.md](../AI-MOTOR.md).

Property Assistant is a home-grown, lightweight, fully local AI core for the whole
system — no LLM, no cloud, no surveillance technology. It combines four
explainable layers: Swedish normalisation with a property lexicon,
a statistical classifier (Naive Bayes) trained on the system's own cases,
case memory (TF–IDF) for similar cases and duplicate warnings, and
knowledge-graph rules with fuzzy urgency.

It suggests category, internal priority and component for cases (customers
never choose priority), scores component failure risk, answers Swedish
free-text register queries, detects cost anomalies, interprets and sorts
folders of agreements/drawings/protocols/invoices in RAM only, and feeds
dashboard insights. Every suggestion carries confidence and a "why".
Accepting or correcting a suggestion trains the engine; learned weights
are a compact record in the same database, so they sync, export and
migrate with everything else. No personal data or raw documents are stored
in the learned state.
