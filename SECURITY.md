# Security

## Report a problem

Please keep the details out of public places. [Open an issue](https://github.com/saiguttula24/two-keys/issues/new) that says only that you have found a security problem. Everybody can read it, so write no details, not even which part of the package it is about. Then wait for the answer. It tells you a private way to send the details.

There, say what you did, what happened, and what should have happened. A few lines of code that show it are the best report.

Problems are fixed in the newest version.

## What counts

A way to break one of these promises with the package used as the README says:

1. **Closed when in doubt.** A tool runs although its rule, the question to the person or the log has failed, or nobody answered in time.
2. **What the person saw is what runs.** A tool gets other arguments than the person approved, one yes is used for two calls, or `askInTerminal` can be made to show something else than the call, or a line from the call without the mark in front.
3. **Nothing is mixed.** A run gets placeholders, limits or strangers of another run.
4. **Private data stays out.** A value that was found or kept reaches the model or the log, also through an error, a key or a nested value.
5. **Strangers cannot use placeholders.** A placeholder that a stranger has typed, in any spelling, reaches a tool as the real value.
6. **The log shows changes.** `checkLog` accepts a log in which a line was changed, removed, added or moved, although nobody calculated new hashes for all lines after it, or although the change is before a hash that you kept elsewhere and passed.
7. **No text is slow.** A text that blocks the program much longer than others of its size.

Also welcome, in public: private data in a common form that is not found, or ordinary text that is hidden by mistake.

## What does not count

- What the README lists under "What it cannot do".
- A model that writes a placeholder itself because a mail told it to. A person decides about such a call if the tool is marked with `leaves`.
- A log that somebody replaced with new hashes from the changed line to the end. No log without a key can show that. The hash that you keep elsewhere does.
- Code in the same program that wants to get around the guard. Whoever can run code there does not need the agent.

## Who we defend against

- **A stranger who writes to your agent**, in a mail, on a web page, in a file. They know this package and its source. They cannot see the placeholders of a run, but they can guess them.
- **A model that wants to finish its task** and tries another way after a no: other spellings, strange arguments, many calls at once.
- **A tired developer** who forgets a rule, misspells a setting or whose tool throws an error with an address in it.
- **Somebody who edits the log afterwards**, but cannot change the hashes that you keep elsewhere.

We trust your code, your tools, the computer it runs on, and the person who decides.
