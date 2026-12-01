"use strict";

// Autonomous Windows launcher for the PF2E VTT.
//
// Double-clicking Start-PF2E.bat runs this file. It builds the client on first
// use, picks a free loopback port, starts the headless server, waits until the
// HTTP API answers, then opens the default browser. No new dependencies: only
// Node's standard library is used.

const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const REPO_ROOT = path.resolve(__dirname, "..");
const CLIENT_ENTRY = path.join(
  REPO_ROOT,
  "packages",
  "client",
  "dist",
  "index.html",
);
const SERVER_ENTRY = path.join(
  REPO_ROOT,
  "packages",
  "server",
  "src",
  "index.js",
);

const DEFAULT_PORT = 3000;
const MAX_PORT_ATTEMPTS = 50;
const READY_TIMEOUT_MS = 15000;
const READY_POLL_MS = 250;
const READY_REQUEST_TIMEOUT_MS = 1000;

/** Build the Vite client when the production bundle is missing. */
function ensureClientBuild() {
  if (fs.existsSync(CLIENT_ENTRY)) {
    return;
  }

  console.log("Собираю клиент...");
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(
    npmCommand,
    ["run", "build", "--workspace=@pf2e/client"],
    {
      cwd: REPO_ROOT,
      stdio: "inherit",
      // npm ships as a .cmd shim on Windows, so it needs a shell there.
      shell: process.platform === "win32",
    },
  );

  if (result.error) {
    console.error("Не удалось запустить сборку клиента:", result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(
      "Сборка клиента завершилась с кодом " + result.status + ". Исправьте ошибки и повторите запуск.",
    );
    process.exit(1);
  }
  if (!fs.existsSync(CLIENT_ENTRY)) {
    console.error(
      "Сборка завершилась, но файл " + CLIENT_ENTRY + " не найден.",
    );
    process.exit(1);
  }
}

/**
 * Find the first TCP port free on 127.0.0.1, starting at `startPort`.
 *
 * @param {number} [startPort]
 * @param {number} [maxAttempts]
 * @returns {Promise<number>}
 */
function findFreePort(startPort = 3000, maxAttempts = 50) {
  return new Promise(function (resolve, reject) {
    const attempts = Math.max(1, Math.floor(maxAttempts));
    const lastPort = startPort + attempts - 1;
    let nextPort = startPort;

    function attempt() {
      if (nextPort > lastPort) {
        reject(
          new Error(
            "Не удалось найти свободный порт в диапазоне " +
              startPort +
              "–" +
              lastPort +
              ".",
          ),
        );
        return;
      }

      const candidate = nextPort++;
      const probe = net.createServer();
      let settled = false;

      probe.once("error", function (error) {
        if (settled) {
          return;
        }
        settled = true;
        // A busy/denied loopback port means "try the next one"; any other
        // socket error is a real failure worth surfacing.
        if (error.code === "EADDRINUSE" || error.code === "EACCES") {
          attempt();
          return;
        }
        reject(error);
      });

      probe.once("listening", function () {
        if (settled) {
          return;
        }
        settled = true;
        probe.close(function (closeError) {
          if (closeError) {
            reject(closeError);
            return;
          }
          resolve(candidate);
        });
      });

      probe.listen(candidate, "127.0.0.1");
    }

    attempt();
  });
}

function delay(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

/** One HTTP readiness probe against the lobby endpoint. */
function probeServer(port) {
  return new Promise(function (resolve) {
    let finished = false;
    const finish = function (ok) {
      if (finished) {
        return;
      }
      finished = true;
      resolve(ok);
    };

    const request = http.get(
      {
        host: "127.0.0.1",
        port: port,
        path: "/api/lobby",
        timeout: READY_REQUEST_TIMEOUT_MS,
      },
      function (response) {
        response.resume();
        finish(response.statusCode >= 200 && response.statusCode < 500);
      },
    );

    request.on("timeout", function () {
      request.destroy();
      finish(false);
    });
    request.on("error", function () {
      finish(false);
    });
  });
}

/**
 * Poll until the server answers or the timeout expires.
 *
 * @returns {Promise<boolean>} true when the API is reachable.
 */
async function waitForServer(port, child) {
  const deadline = Date.now() + READY_TIMEOUT_MS;

  while (true) {
    if (child.exitCode !== null || child.signalCode !== null) {
      return false;
    }
    if (await probeServer(port)) {
      return true;
    }
    if (Date.now() >= deadline) {
      return false;
    }
    await delay(READY_POLL_MS);
  }
}

/** Open `url` in the user's default browser. */
function openBrowser(url) {
  let command;
  let args;

  if (process.platform === "win32") {
    command = "cmd";
    args = ["/c", "start", "", url];
  } else if (process.platform === "darwin") {
    command = "open";
    args = [url];
  } else {
    command = "xdg-open";
    args = [url];
  }

  try {
    const opener = spawn(command, args, {
      detached: true,
      stdio: "ignore",
    });
    opener.on("error", function () {
      console.warn(
        "Не удалось автоматически открыть браузер. Откройте адрес вручную: " +
          url,
      );
    });
    opener.unref();
  } catch (error) {
    console.warn(
      "Не удалось автоматически открыть браузер (" +
        error.message +
        "). Откройте адрес вручную: " +
        url,
    );
  }
}

function printReadyBanner(port) {
  const url = "http://localhost:" + port;
  const line = "=".repeat(64);

  console.log("");
  console.log(line);
  if (port !== DEFAULT_PORT) {
    console.log(
      "Порт " +
        DEFAULT_PORT +
        " был занят, выбран свободный порт " +
        port,
    );
  }
  console.log("PF2E VTT сервер запущен: " + url);
  console.log(
    "Не закрывайте это окно, пока идёт игра. Закройте окно или нажмите Ctrl+C для остановки сервера.",
  );
  console.log(line);
  console.log("");
}

async function main() {
  if (!fs.existsSync(SERVER_ENTRY)) {
    console.error("Файл сервера не найден: " + SERVER_ENTRY);
    process.exit(1);
  }

  ensureClientBuild();

  let port;
  try {
    port = await findFreePort(DEFAULT_PORT, MAX_PORT_ATTEMPTS);
  } catch (error) {
    console.error("Не удалось подобрать свободный порт: " + error.message);
    process.exit(1);
  }

  const serverProcess = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      PORT: String(port),
      PF2E_PERSIST: "1",
    },
  });

  let shuttingDown = false;

  serverProcess.on("error", function (error) {
    console.error("Не удалось запустить сервер: " + error.message);
    process.exit(1);
  });

  serverProcess.on("exit", function (code, signal) {
    if (shuttingDown) {
      process.exit(0);
      return;
    }
    if (signal) {
      console.error("Сервер остановлен сигналом " + signal + ".");
    } else if (code !== 0) {
      console.error("Сервер завершился с кодом " + code + ".");
    }
    process.exit(typeof code === "number" ? code : 1);
  });

  function requestShutdown(signal) {
    if (shuttingDown) {
      // A second Ctrl+C means "stop now".
      try {
        serverProcess.kill();
      } catch (error) {
        // The process may already be gone.
      }
      process.exit(1);
      return;
    }

    shuttingDown = true;
    console.log("");
    console.log("Останавливаю сервер, сохраняю данные...");

    if (
      serverProcess.exitCode !== null ||
      serverProcess.signalCode !== null
    ) {
      process.exit(0);
      return;
    }

    try {
      serverProcess.kill(signal);
    } catch (error) {
      // Fall through to the forced-shutdown timer.
    }

    // Never hang forever if the child ignores the signal.
    const forceTimer = setTimeout(function () {
      try {
        serverProcess.kill("SIGKILL");
      } catch (error) {
        // Already exited.
      }
      process.exit(0);
    }, 10000);
    forceTimer.unref();
  }

  process.on("SIGINT", function () {
    requestShutdown("SIGINT");
  });
  process.on("SIGTERM", function () {
    requestShutdown("SIGTERM");
  });

  const ready = await waitForServer(port, serverProcess);
  if (!ready) {
    console.error(
      "Сервер не ответил на http://127.0.0.1:" +
        port +
        "/api/lobby за " +
        READY_TIMEOUT_MS / 1000 +
        " секунд.",
    );
    shuttingDown = true;
    try {
      serverProcess.kill();
    } catch (error) {
      // Already exited.
    }
    process.exit(1);
  }

  printReadyBanner(port);
  openBrowser("http://localhost:" + port);
}

if (require.main === module) {
  main().catch(function (error) {
    console.error("Лаунчер завершился с ошибкой:", error);
    process.exit(1);
  });
}

module.exports = { findFreePort };
