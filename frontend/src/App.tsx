import { Fragment, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Dialog, Transition } from "@headlessui/react";
import { AdjustmentsHorizontalIcon, ArrowDownTrayIcon, CommandLineIcon } from "@heroicons/react/24/outline";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

type PortMode = "access" | "trunk" | "qinq" | "disabled";

type PortAdvancedSettings = {
  description?: string;
  speed?: string;
  duplex?: string;
  storm_control?: string;
  note?: string;
};

type PortConfig = {
  name: string;
  mode: PortMode;
  access_vlan?: number;
  allowed_vlans?: string;
  outer_vlan?: number;
  inner_vlan?: number;
  advanced: PortAdvancedSettings;
};

type ConfigurationResponse = {
  cli_script: string;
  configuration: string;
  metadata: Record<string, unknown>;
};

type HealthReport = {
  issues: string[];
  warnings: string[];
  summary: string;
};

const modeOptions: { value: PortMode; label: string }[] = [
  { value: "access", label: "Access" },
  { value: "trunk", label: "Trunk" },
  { value: "qinq", label: "QinQ" },
  { value: "disabled", label: "Disabled" }
];

const defaultAdvancedSettings: PortAdvancedSettings = {};

function buildConfigurationPayload(model: string, ports: PortConfig[]) {
  return {
    model,
    ports,
    metadata: {
      generated_at: new Date().toISOString()
    }
  };
}

export default function App() {
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [ports, setPorts] = useState<PortConfig[]>([]);
  const [preview, setPreview] = useState<ConfigurationResponse | null>(null);
  const [healthReport, setHealthReport] = useState<HealthReport | null>(null);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [activePort, setActivePort] = useState<PortConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  useEffect(() => {
    axios
      .get<string[]>(`${API_BASE_URL}/models`)
      .then((response) => {
        setModels(response.data);
        if (response.data.length > 0) {
          setSelectedModel(response.data[0]);
        }
      })
      .catch((err) => {
        setError(err.message);
      });
  }, []);

  useEffect(() => {
    if (!selectedModel) {
      return;
    }
    axios
      .get<{ ports: { name: string; mode: PortMode }[] }>(`${API_BASE_URL}/templates/${selectedModel}`)
      .then((response) => {
        const initialPorts: PortConfig[] = response.data.ports.map((port) => ({
          name: port.name,
          mode: port.mode,
          advanced: { ...defaultAdvancedSettings }
        }));
        setPorts(initialPorts);
      })
      .catch((err) => {
        setError(err.message);
      });
  }, [selectedModel]);

  const configurationPayload = useMemo(() => {
    if (!selectedModel) {
      return null;
    }
    return buildConfigurationPayload(selectedModel, ports);
  }, [selectedModel, ports]);

  useEffect(() => {
    if (!configurationPayload) {
      return;
    }
    setIsLoadingPreview(true);
    axios
      .post<ConfigurationResponse>(`${API_BASE_URL}/config/preview`, configurationPayload)
      .then((response) => {
        setPreview(response.data);
        setError(null);
      })
      .catch((err) => {
        setError(err.response?.data?.detail ?? err.message);
      })
      .finally(() => setIsLoadingPreview(false));

    axios
      .post<HealthReport>(`${API_BASE_URL}/config/health`, configurationPayload)
      .then((response) => setHealthReport(response.data))
      .catch(() => void 0);
  }, [configurationPayload]);

  function updatePort(index: number, updates: Partial<PortConfig>) {
    setPorts((current) => {
      const next = [...current];
      const advancedUpdates = updates.advanced ?? {};
      next[index] = {
        ...next[index],
        ...updates,
        advanced: { ...next[index].advanced, ...advancedUpdates }
      };
      return next;
    });
  }

  function openAdvanced(port: PortConfig, index: number) {
    setActivePort({ ...port });
    setIsAdvancedOpen(true);
  }

  function applyAdvanced(updates: PortAdvancedSettings) {
    if (!activePort) {
      return;
    }
    const index = ports.findIndex((port) => port.name === activePort.name);
    if (index >= 0) {
      updatePort(index, { advanced: updates });
    }
    setIsAdvancedOpen(false);
  }

  function handleApplyChanges() {
    if (!configurationPayload) {
      return;
    }
    axios
      .post<ConfigurationResponse>(`${API_BASE_URL}/config/generate`, configurationPayload)
      .then((response) => {
        setPreview(response.data);
        setError(null);
      })
      .catch((err) => {
        setError(err.response?.data?.detail ?? err.message);
      });
  }

  function downloadFile(filename: string, content: string) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function handleExportConfiguration() {
    if (!preview) {
      return;
    }
    downloadFile(`${selectedModel}.cfg`, preview.configuration);
  }

  function handleDownloadCli() {
    if (!preview) {
      return;
    }
    downloadFile(`${selectedModel}.txt`, preview.cli_script);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div>
            <h1 className="text-2xl font-semibold">Raisecom Configurator v6.2</h1>
            <p className="text-sm text-slate-400">Генерація конфігурацій без підключення до обладнання</p>
          </div>
          <div>
            <select
              value={selectedModel}
              onChange={(event) => setSelectedModel(event.target.value)}
              className="rounded-md border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-100 focus:border-indigo-400 focus:outline-none"
            >
              {models.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[3fr_2fr]">
        <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-4 shadow-xl shadow-black/40">
          <h2 className="text-lg font-semibold">Порти</h2>
          {error && <p className="rounded border border-rose-500 bg-rose-950/50 p-3 text-sm text-rose-200">{error}</p>}
          <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {ports.map((port, index) => (
              <div key={port.name} className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3 md:flex-row md:items-end">
                <div className="md:w-24">
                  <p className="text-sm font-medium text-indigo-300">{port.name}</p>
                </div>
                <div className="flex flex-1 flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-xs text-slate-400">Режим</label>
                    <select
                      className="mt-1 w-32 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                      value={port.mode}
                      onChange={(event) => updatePort(index, { mode: event.target.value as PortMode })}
                    >
                      {modeOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {port.mode === "access" && (
                    <div>
                      <label className="block text-xs text-slate-400">VLAN ID</label>
                      <input
                        type="number"
                        min={1}
                        max={4094}
                        value={port.access_vlan ?? ""}
                        onChange={(event) =>
                          updatePort(index, { access_vlan: event.target.value ? Number(event.target.value) : undefined })
                        }
                        className="mt-1 w-24 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                      />
                    </div>
                  )}

                  {port.mode === "trunk" && (
                    <div className="flex-1">
                      <label className="block text-xs text-slate-400">Allowed VLANs</label>
                      <input
                        type="text"
                        value={port.allowed_vlans ?? ""}
                        onChange={(event) => updatePort(index, { allowed_vlans: event.target.value })}
                        placeholder="10-20,30"
                        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                      />
                    </div>
                  )}

                  {port.mode === "qinq" && (
                    <>
                      <div>
                        <label className="block text-xs text-slate-400">Outer VLAN</label>
                        <input
                          type="number"
                          min={1}
                          max={4094}
                          value={port.outer_vlan ?? ""}
                          onChange={(event) =>
                            updatePort(index, {
                              outer_vlan: event.target.value ? Number(event.target.value) : undefined
                            })
                          }
                          className="mt-1 w-24 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400">Inner VLAN</label>
                        <input
                          type="number"
                          min={1}
                          max={4094}
                          value={port.inner_vlan ?? ""}
                          onChange={(event) =>
                            updatePort(index, {
                              inner_vlan: event.target.value ? Number(event.target.value) : undefined
                            })
                          }
                          className="mt-1 w-24 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                        />
                      </div>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => openAdvanced(port, index)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-indigo-400 hover:text-indigo-300"
                  >
                    <AdjustmentsHorizontalIcon className="h-4 w-4" />
                    Додатково
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleApplyChanges}
              className="inline-flex items-center gap-2 rounded-md bg-indigo-500 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-indigo-400"
            >
              💾 Застосувати зміни
            </button>
            <button
              type="button"
              onClick={handleDownloadCli}
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:border-indigo-400 hover:text-indigo-300"
            >
              <CommandLineIcon className="h-4 w-4" />
              👁 Перегляд команд
            </button>
            <button
              type="button"
              onClick={handleExportConfiguration}
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 hover:border-emerald-400 hover:text-emerald-300"
            >
              <ArrowDownTrayIcon className="h-4 w-4" />
              📤 Експортувати конфігурацію
            </button>
          </div>
        </section>

        <section className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 shadow-xl shadow-black/40">
            <h2 className="text-lg font-semibold">Real-time Preview</h2>
            {isLoadingPreview && <p className="text-sm text-slate-400">Оновлення попереднього перегляду…</p>}
            <pre className="mt-2 max-h-[40vh] overflow-y-auto rounded-lg bg-slate-950/80 p-3 text-xs leading-relaxed text-emerald-200">
              {preview?.cli_script ?? "Очікування даних…"}
            </pre>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 shadow-xl shadow-black/40">
            <h2 className="text-lg font-semibold">Smart Validation</h2>
            <p className="text-sm text-slate-400">{healthReport?.summary ?? "Очікування результатів"}</p>
            <ul className="mt-2 space-y-1 text-sm">
              {healthReport?.warnings.map((warning) => (
                <li key={warning} className="text-amber-300">⚠️ {warning}</li>
              ))}
              {healthReport?.issues.map((issue) => (
                <li key={issue} className="text-rose-300">❗ {issue}</li>
              ))}
              {healthReport && healthReport.warnings.length === 0 && healthReport.issues.length === 0 && (
                <li className="text-emerald-300">✅ Ніяких проблем не знайдено</li>
              )}
            </ul>
          </div>
        </section>
      </main>

      <Transition.Root show={isAdvancedOpen} as={Fragment}>
        <Dialog as="div" className="relative z-10" onClose={setIsAdvancedOpen}>
          <Transition.Child
            as={Fragment}
            enter="ease-out duration-300"
            enterFrom="opacity-0"
            enterTo="opacity-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100"
            leaveTo="opacity-0"
          >
            <div className="fixed inset-0 bg-black/70" />
          </Transition.Child>

          <div className="fixed inset-0 z-10 overflow-y-auto">
            <div className="flex min-h-full items-end justify-center p-4 text-center sm:items-center sm:p-0">
              <Transition.Child
                as={Fragment}
                enter="ease-out duration-300"
                enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                enterTo="opacity-100 translate-y-0 sm:scale-100"
                leave="ease-in duration-200"
                leaveFrom="opacity-100 translate-y-0 sm:scale-100"
                leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
              >
                <Dialog.Panel className="relative transform overflow-hidden rounded-lg border border-slate-700 bg-slate-900 px-6 pb-6 pt-5 text-left shadow-xl transition-all sm:my-8 sm:w-full sm:max-w-lg">
                  <Dialog.Title as="h3" className="text-lg font-semibold leading-6 text-slate-100">
                    Додаткові налаштування — {activePort?.name}
                  </Dialog.Title>
                  <div className="mt-4 space-y-3">
                    <div>
                      <label className="block text-xs text-slate-400">Опис</label>
                      <input
                        type="text"
                        defaultValue={activePort?.advanced.description ?? ""}
                        onChange={(event) =>
                          setActivePort((current) =>
                            current ? { ...current, advanced: { ...current.advanced, description: event.target.value } } : current
                          )
                        }
                        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs text-slate-400">Швидкість</label>
                        <input
                          type="text"
                          defaultValue={activePort?.advanced.speed ?? ""}
                          onChange={(event) =>
                            setActivePort((current) =>
                              current ? { ...current, advanced: { ...current.advanced, speed: event.target.value } } : current
                            )
                          }
                          placeholder="auto / 1G / 100M"
                          className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400">Duplex</label>
                        <input
                          type="text"
                          defaultValue={activePort?.advanced.duplex ?? ""}
                          onChange={(event) =>
                            setActivePort((current) =>
                              current ? { ...current, advanced: { ...current.advanced, duplex: event.target.value } } : current
                            )
                          }
                          placeholder="auto / full / half"
                          className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400">Storm control</label>
                      <input
                        type="text"
                        defaultValue={activePort?.advanced.storm_control ?? ""}
                        onChange={(event) =>
                          setActivePort((current) =>
                            current
                              ? { ...current, advanced: { ...current.advanced, storm_control: event.target.value } }
                              : current
                          )
                        }
                        placeholder="broadcast 5"
                        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400">Коментар</label>
                      <textarea
                        rows={3}
                        defaultValue={activePort?.advanced.note ?? ""}
                        onChange={(event) =>
                          setActivePort((current) =>
                            current ? { ...current, advanced: { ...current.advanced, note: event.target.value } } : current
                          )
                        }
                        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div className="mt-6 flex justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setIsAdvancedOpen(false)}
                      className="rounded-md border border-slate-600 px-4 py-2 text-sm text-slate-200 hover:border-rose-400 hover:text-rose-300"
                    >
                      Скасувати
                    </button>
                    <button
                      type="button"
                      onClick={() => activePort && applyAdvanced(activePort.advanced)}
                      className="rounded-md bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-400"
                    >
                      Зберегти
                    </button>
                  </div>
                </Dialog.Panel>
              </Transition.Child>
            </div>
          </div>
        </Dialog>
      </Transition.Root>
    </div>
  );
}
