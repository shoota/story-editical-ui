# The sample site on GitHub Pages

The static Storybook of `examples/shadcn-ui` (shadcn/ui on Tailwind CSS v4, design.md §3.34) is published at
<https://shoota.github.io/story-editical-ui/>, so that the editor can be tried without cloning the repository.

## What works there, and what does not

A static build has no dev server. The manager learns which features are on, and writes files, by asking the dev server of
`storybook dev`; with none, it falls back to the core editor and says so in the panel
("Saving to files and the AI agent are available only with storybook dev").

| Works on the site (in the browser, nothing is saved) | Needs `npm run storybook:shadcn` |
| --- | --- |
| Edit mode and selecting, text edits (in place and in the panel) | Saving an edit to the story file ("Save to this story") and every other file write |
| The class editor (the classes that the page's style sheets have) and the token picker | The AI agent |
| Layers and the layout controls | The optional features: forced states, contrast, viewports, themes, content stress, accessibility lenses, color vision, redlines, token lint, CSS coverage, media emulation, `embedStory`, custom elements, the tokens file, "Copy as styled HTML" and "Copy as PNG" |
| The three design pages, with the edits that were saved in their story files | Duplicating a story, copying a component to another story, "New screen", "Take back", "Apply edits to source" |
| "Copy as HTML" and "Copy prompt" | |
| The toolbar's light and dark theme | |

What the flow `35-shadcn-static.js` checks on the built site: edit mode, a text edit, a class and a token, the saved edits
of the pages, the theme toolbar, that none of the optional controls is drawn, and the note in the panel. The rest of the
left column is the editor's own code in the browser, which the site has in full; it was not checked one by one.

Nothing an edit does reaches a file: the site has no way to write one. The landing story, `Introduction`, says the same in
the browser.

Making the optional features work in a static build would need a change to the addon: the manager would have to read the
feature list from somewhere other than the dev server (a file written at build time). That was not done.

## How it is published

`scripts/deploy-pages.sh` builds the example with `storybook build` into a temporary folder and publishes it as a new
commit on the `gh-pages` branch, which GitHub Pages serves.

```sh
git checkout main && git pull
scripts/deploy-pages.sh          # build, check, publish
scripts/deploy-pages.sh --build  # build and check only; prints the folder that it left
```

- **It publishes what `main` is.** It refuses to publish with a changed working tree or when `HEAD` is not the remote's
  `main` (`ALLOW_UNSYNCED=1` overrides, for a preview).
- **Nothing of this machine goes into the site.** After the build it looks in every file for the repository's path, the
  home folder, `/Users/`, `/home/` and the git user's name and email, and stops listing the files that have one. Storybook
  also writes the first-run time of the machine into `project.json`, which the site does not read, so the file is removed.
- **No Jekyll.** A `.nojekyll` file keeps GitHub from running Jekyll on the branch (it would drop files whose names start
  with `_`).
- **The branch only grows.** Each run replaces the files of the branch with the build and adds one commit
  ("Publish the sample site from <sha>"); it never forces a push. `COMMIT_TRAILER` adds a line to the commit message.
  The commit has the author that git is configured with (`user.name` and `user.email`, or `GIT_AUTHOR_NAME` and the
  like, which is how a CI job gives one); the script makes none up, and git stops it with "Author identity unknown"
  where there is none (without `user.useConfigOnly`, which the script sets, git would have made a name and an address from
  the login and the host name: tried in a repository with no configuration, it gave `<login>@<host>.local`).
- **A sub-path.** A project site is served under `/<repository>/`; Storybook's build uses relative addresses, and flow
  `e2e/flows/35-shadcn-static.js` checks the build served under `/story-editical-ui/`: every request goes to the same
  origin under that path and none fails.

Pages is switched on once, for the branch (Settings, Pages, "Deploy from a branch", `gh-pages`, `/ (root)`), or with:

```sh
gh api -X POST repos/<owner>/<repository>/pages -f 'source[branch]=gh-pages' -f 'source[path]=/'
```

There is no CI in this repository, so the site is published by hand and can be behind `main`. To take the site down,
delete the `gh-pages` branch or switch Pages off.

## Checking a build

```sh
scripts/deploy-pages.sh --build     # prints the folder that it left: "Built and checked: <folder> (6.9M)"
mkdir -p serve && cp -R <folder> serve/story-editical-ui
(cd serve && python3 -m http.server 6031 --bind 127.0.0.1)
```

The address is then `http://127.0.0.1:6031/story-editical-ui/`, which is what `35-shadcn-static.js` opens.
