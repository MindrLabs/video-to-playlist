import { createWebSocketClient, socketUrlFor } from "./websocket-client.js";

const DEFAULT_BASE_URL = "http://127.0.0.1:8080/api";

const FILE_EXTENSION_PATTERN = /\.([A-Za-z0-9]+)$/;

export function fileFormat(fileName) {
  const match = FILE_EXTENSION_PATTERN.exec(String(fileName || ""));

  return match ? match[1].toLowerCase() : null;
}

async function readError(response) {
  const text = await response.text();

  try {
    const detail = JSON.parse(text).detail;

    return detail != null ? detail : text;
  } catch (parseFailure) {
    return text || "HTTP " + response.status;
  }
}

export function createApi(baseUrl) {
  const url = baseUrl || DEFAULT_BASE_URL;
  const socket = createWebSocketClient(socketUrlFor(url));

  async function runToCompletion(workflowId, input) {
    const started = await socket.runWorkflow(workflowId, input);
    const final = await socket.watchTask(started.task_id);

    if (String(final.status).toLowerCase() !== "completed") {
      throw new Error(final.error || "The workflow did not complete.");
    }

    return final.output;
  }

  return {
    workflowSchema: async (workflowId) => {
      const response = await fetch(url + "/workflows/" + workflowId + "/schema");

      if (!response.ok) throw new Error(await readError(response));

      return response.json();
    },

    linkDefaults: async (link) => {
      return runToCompletion("resolve-link-defaults", { url: link });
    },

    fileDefaults: async (file) => {
      const opaque = new File([file], file.name, { type: "application/octet-stream" });

      return runToCompletion("resolve-file-defaults", {
        file: socket.streamFile(opaque),
        format: fileFormat(file.name),
      });
    },

    coverDefaults: async (file) => {
      return runToCompletion("resolve-cover-defaults", { cover_image: socket.streamFile(file) });
    },

    startRender: async (input) => {
      return socket.runWorkflow("render-playlist", input);
    },

    watchTask: async (taskId, onState) => {
      return socket.watchTask(taskId, onState);
    },

    resumeTask: async (taskId) => {
      return socket.resumeTask(taskId);
    },

    cancelTask: async (taskId) => {
      const response = await fetch(url + "/tasks/" + taskId + "/cancel", { method: "POST" });

      if (!response.ok) throw new Error(await readError(response));
    },
  };
}
