from dify_plugin import DifyPluginEnv, Plugin

# A video takes minutes. Dify itself stops a tool after 10 minutes.
plugin = Plugin(DifyPluginEnv(MAX_REQUEST_TIMEOUT=600))

if __name__ == "__main__":
    plugin.run()
