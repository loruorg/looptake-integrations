# Looptake

Tools for [Looptake](https://looptake.com), an open-source AI video studio with every Higgsfield feature. A
workflow or an agent makes images, video clips, speech and whole videos from one idea, and runs one-click apps.

The plugin needs Dify 1.21.1 or later, and an API key of your own Looptake server or of Looptake Cloud, the hosted
version. [Self-hosting](https://looptake.com/developers/docs/self-host) is free. On Looptake Cloud, API keys come
with the [paid plans](https://looptake.com/pricing), from USD 8 a month.

Source code: https://github.com/loruorg/looptake-integrations/tree/main/dify

## Setup

1. In Looptake, open **Settings > Developers** and create an API key with the scopes `generations:read` and
   `generations:write`. It starts with `lt_live_` and is shown once.
2. In Dify, install the plugin, open Looptake under the tools and select **Authorize**.
3. Paste the key. For your own server, set **API URL** to its address and `/api/v1`, such as
   `https://studio.example.com/api/v1`. Keep the default for Looptake Cloud.

Dify must reach that address, and the storage of your Looptake, to copy the finished files. The plugin connects to
no other service.

## Tools

| Tool | Does |
| --- | --- |
| Generate an image | makes one or more images from a prompt, also from reference images |
| Generate a video | makes one clip from a prompt, also from a first frame |
| Generate speech | speaks a text and gives an MP3 |
| Make a production | makes a whole video from one idea: script, cast, storyboard, shots, voice, music and edit |
| List apps | lists the one-click apps that your server can run, with their inputs |
| Run an app | runs one of them, such as `headshot`, `product-360`, `dub` or `click-to-ad` |
| Get a result | reads the state and the files of what another tool started |

The list of models comes from your server.

## Usage in a workflow

This workflow turns one line about a product into a clip:

1. **Generate an image** with the line as its prompt.
2. **Generate a video** with `url` of the first tool as **First frame URL**.
3. **Output** with `files` of the second tool.

Each tool gives:

| Output | What it is |
| --- | --- |
| `files` | a copy of each finished file in Dify, up to 30 MB a file |
| `url` | the address of the first file in your Looptake. It can expire |
| `id`, `type` | what **Get a result** needs |
| `status` | `succeeded` or `done` when the result is ready, else `queued`, `running` or `approval` |

A tool waits for the result, for as long as **Wait up to** says, and fails when the result takes longer. The work
goes on in Looptake, and the error has its ID. Dify stops a tool after 10 minutes by default. A production can take
longer than that. **Make a production** gives its ID at once, and **Get a result** reads it later.

## Usage with an agent

Add the tools to the agent and choose the model, the quality and the wait in the settings of each tool. The agent
fills in the prompt, the first frame and the length. Each call costs money at your model provider, or credits on
Looptake Cloud. **Draft** uses the cheapest quality of the model.

## Help

Write to contact@looptake.com or open an [issue](https://github.com/loruorg/looptake-integrations/issues). What the
plugin sends is in [PRIVACY.md](PRIVACY.md). MIT license. Looptake is not affiliated with Dify or Higgsfield.
