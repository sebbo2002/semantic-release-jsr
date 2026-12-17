import type {
    PrepareContext,
    PublishContext,
    VerifyConditionsContext,
    VerifyReleaseContext,
} from 'semantic-release';

import SemanticReleaseError from '@semantic-release/error';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import type {
    NormalizedPluginConfig,
    PluginConfig,
    PublishResponse,
    PublishResponseContext,
} from './types.ts';

export async function parseConfig(
    config: PluginConfig,
    context?: PrepareContext | PublishContext | VerifyConditionsContext,
): Promise<NormalizedPluginConfig> {
    const cwd = config.cwd || context?.cwd || process.cwd();

    let pkgJsonPath: null | string =
        config.pkgJsonPath || join(cwd, 'package.json');
    if (!config.pkgJsonPath && !existsSync(pkgJsonPath)) {
        pkgJsonPath = null;
    }

    let name: string | undefined;
    const versionJsonPaths: string[] = [];
    const jsrJsonPath = join(cwd, 'jsr.json');
    const denoJsonPath = join(cwd, 'deno.json');
    if (existsSync(jsrJsonPath)) {
        versionJsonPaths.push(jsrJsonPath);
    }
    if (existsSync(denoJsonPath)) {
        versionJsonPaths.push(denoJsonPath);
    }
    if (pkgJsonPath) {
        versionJsonPaths.push(pkgJsonPath);
    }

    for (const path of versionJsonPaths) {
        const content = await readFile(path, 'utf8');
        const json = JSON.parse(content);
        if (!name && json.name) {
            name = json.name;
        }
    }
    if (!name) {
        throw new SemanticReleaseError(
            'No name found in jsr.json or deno.json',
            'ERR_NO_NAME',
            'A package name is required to publish to JSR.io',
        );
    }

    const publishArgs = config.publishArgs?.slice(0) || [];
    if (
        (config.allowDirty === undefined || config.allowDirty) &&
        !publishArgs.includes('--allow-dirty')
    ) {
        publishArgs.push('--allow-dirty');
    }

    return {
        cwd,
        name,
        prepare: {
            versionJsonPaths,
        },
        publish: {
            publishArgs,
        },
    };
}

let jsrBinPathCache: string | undefined;
export function generatePublishResponse(
    config: NormalizedPluginConfig,
    context: PublishResponseContext,
): PublishResponse {
    let url = `https://jsr.io/${config.name}/versions`;
    if (context.nextRelease) {
        url = `https://jsr.io/${config.name}@${context.nextRelease.version}`;
    }

    return {
        name: 'JSR.io',
        url,
    };
}

export function getJsrBinPath(): string {
    if (jsrBinPathCache) {
        return jsrBinPathCache;
    }

    const require = createRequire(import.meta.url);
    const pkgJsonPath = require.resolve('jsr/package.json');
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    const bin =
        typeof pkgJson.bin === 'string' ? pkgJson.bin : pkgJson.bin?.jsr;
    if (typeof bin !== 'string' || !bin) {
        throw new Error(
            'Could not resolve the jsr binary from jsr/package.json',
        );
    }

    jsrBinPathCache = join(dirname(pkgJsonPath), bin);
    return jsrBinPathCache;
}

export function getPublishArgs(config: NormalizedPluginConfig): string[] {
    return [
        'publish',
        ...config.publish.publishArgs.filter((arg) => arg !== '--verbose'),
    ];
}

export async function publish(
    config: NormalizedPluginConfig,
    context: PublishContext | VerifyConditionsContext,
): Promise<void> {
    context.logger.log(
        `Run jsr publish in ${config.cwd} with ${JSON.stringify(config.publish)}`,
    );

    const ms = Date.now();
    try {
        const binPath = getJsrBinPath();
        await new Promise<void>((resolve, reject) => {
            const child = spawn(
                process.execPath,
                [binPath, ...getPublishArgs(config)],
                {
                    cwd: config.cwd,
                    env: process.env,
                    stdio: 'inherit',
                },
            );
            child.on('error', (error) => {
                reject(
                    new Error(`Failed to spawn jsr publish: ${error.message}`, {
                        cause: error,
                    }),
                );
            });
            child.on('exit', (code, signal) => {
                if (code === 0) {
                    resolve();
                } else if (signal) {
                    reject(
                        new Error(
                            `jsr publish was terminated by signal ${signal}`,
                        ),
                    );
                } else {
                    reject(
                        new Error(
                            `jsr publish exited with a non-zero exit code (${code})`,
                        ),
                    );
                }
            });
        });
        context.logger.log(
            `jsr publish run successfully (took ${Date.now() - ms} ms)`,
        );
    } catch (error) {
        context.logger.log(`jsr publish failed after ${Date.now() - ms} ms:`);
        context.logger.error(error instanceof Error ? error.stack : error);
        throw error;
    }
}

export function replaceTopLevelVersion(
    content: string,
    nextVersion: string,
): null | string {
    let depth = 0;
    let index = 0;

    while (index < content.length) {
        const char = content[index];

        if (char === '"') {
            let end = index + 1;
            while (end < content.length) {
                if (content[end] === '\\') {
                    end += 2;
                    continue;
                }
                if (content[end] === '"') {
                    break;
                }
                end++;
            }

            const raw = content.slice(index + 1, end);
            index = end + 1;

            if (depth !== 1 || raw !== 'version') {
                continue;
            }

            let colonIndex = index;
            while (
                colonIndex < content.length &&
                /\s/.test(content[colonIndex])
            ) {
                colonIndex++;
            }
            if (content[colonIndex] !== ':') {
                continue;
            }

            let valueQuoteIndex = colonIndex + 1;
            while (
                valueQuoteIndex < content.length &&
                /\s/.test(content[valueQuoteIndex])
            ) {
                valueQuoteIndex++;
            }
            if (content[valueQuoteIndex] !== '"') {
                continue;
            }

            const valueStart = valueQuoteIndex + 1;
            let valueEnd = valueStart;
            while (valueEnd < content.length) {
                if (content[valueEnd] === '\\') {
                    valueEnd += 2;
                    continue;
                }
                if (content[valueEnd] === '"') {
                    break;
                }
                valueEnd++;
            }

            return (
                content.slice(0, valueStart) +
                nextVersion +
                content.slice(valueEnd)
            );
        }

        if (char === '{' || char === '[') {
            depth++;
        } else if (char === '}' || char === ']') {
            depth--;
        }
        index++;
    }

    return null;
}

export async function updateVersionJson(
    file: string,
    context: VerifyReleaseContext,
) {
    if (!context.nextRelease) {
        return;
    }

    context.logger.log(`Updating version in ${file}`);
    const nextVersion = context.nextRelease.version;
    const content = await readFile(file, 'utf8');
    const oldJson = JSON.parse(content);
    if (oldJson.version === nextVersion) {
        context.logger.log(`Skipped, ${file} is already up to date`);
        return;
    }

    const versionReplaceError = () =>
        new SemanticReleaseError(
            `Failed to replace version in ${file}`,
            'ERR_VERSION_REPLACE',
            `The version in ${file} could not be updated to ${nextVersion}. Please check if the file ` +
                `is valid JSON and contains a "version" field.`,
        );

    const updatedContent = replaceTopLevelVersion(content, nextVersion);
    if (updatedContent === null) {
        throw versionReplaceError();
    }

    const newJson = JSON.parse(updatedContent);
    if (newJson.version !== nextVersion) {
        throw versionReplaceError();
    }

    await writeFile(file, updatedContent, 'utf8');
    context.logger.log(`Wrote new version to ${file}`);
}
