# Looptake for Activepieces

A piece for [Activepieces](https://www.activepieces.com) that makes images, clips, speech and whole videos with
[Looptake](https://looptake.com), an open-source AI video studio with every Higgsfield feature. It works with
your own Looptake server and with Looptake Cloud, the hosted version.

## Install

In Activepieces, open **Platform Admin > Setup > Pieces > Install Piece**, choose **NPM Registry** and enter
`@looptake/piece-looptake` with the newest version.

## Set up

1. In Looptake, open **Settings > Developers** and create an API key with the scopes `generations:read`,
   `generations:write` and `assets:write`. The trigger also needs `webhooks:write`.
2. Add a Looptake step to a flow and connect with the key. For your own server, set **API URL** to its address and
   `/api/v1`, such as `https://studio.example.com/api/v1`.

Every [self-hosted server](https://looptake.com/developers/docs/self-host) has API keys. On Looptake Cloud, they
come with every [plan](https://looptake.com/pricing), also Free.

## Actions

| Action | Does |
| --- | --- |
| Generate Image | makes one or more images from a prompt, also from reference images |
| Generate Video | makes one clip from a prompt, also from a first or last frame |
| Generate Speech | speaks a text and gives an MP3 |
| Make a Production | makes a whole video from one idea: script, cast, storyboard, shots, voice, music and edit |
| Run an App | runs a one-click app, such as Headshot, Product 360, Dub or Click to ad |
| Upload a File | puts an image, a clip or a recording in your library, and gives its URL for the other steps |
| Get a Run or Production | reads the state and the files of what an earlier step started |
| Custom API Call | calls any route of the [API](https://looptake.com/developers/reference) |

The lists of models, voices, templates and apps come from your server, and the fields of an app change with the
app.

Each step that makes something gives `id`, `type`, `status`, `url` (the first file) and `files`. The URLs can
expire, so save a file in the same flow if you need it later.

### Waiting

An action waits for the result, for as long as **Wait Up To (Seconds)** says, and fails when the result takes
longer. The work goes on in Looptake, and the error has its ID. Activepieces stops a flow after 10 minutes by
default. A production can take longer than that, so start it with a wait of 0, add a **Delay** step, and read it
with **Get a Run or Production**.

Retries are off, because each try makes and bills a new result.

## Trigger

**Generation Ready or Post Published** starts a flow when an image, a clip or a recording is ready, when a studio
video is ready, or when a post is published or fails. It makes a webhook in Looptake and removes it when you turn
the flow off. Your Activepieces needs a public https address for it.

## Tests

`npm test` checks the types, builds the package and tests it against a stand-in for the API. `sh test/run.sh 0.95.0`
installs it in a real Activepieces and runs two flows against a real Looptake.

## Help

Open an [issue](https://github.com/loruorg/looptake-integrations/issues) or write to contact@looptake.com.

[MIT license](LICENSE). Looptake is not affiliated with Activepieces or Higgsfield.
