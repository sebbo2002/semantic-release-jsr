'use strict';

import * as assert from 'node:assert';
import {
    chmod,
    mkdtemp,
    readFile,
    realpath,
    rm,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    generatePublishResponse,
    jsrPublish,
    type NormalizedPluginConfig,
    parseConfig,
    type PublishResponseContext,
    updateVersionJson,
} from '../../src/index.ts';
import { getPublishArgs } from '../../src/utils.ts';

describe('Utils', function () {
    describe('parseConfig()', function () {
        describe('should work for this project', async function () {
            const result = await parseConfig({});

            assert.ok(result.cwd);
            assert.strictEqual(result.name, '@sebbo2002/semantic-release-jsr');
            assert.deepStrictEqual(result.prepare, {
                versionJsonPaths: [result.cwd + '/package.json'],
            });

            assert.deepStrictEqual(result.publish, {
                publishArgs: ['--allow-dirty'],
            });
        });
        it('should omit --allow-dirty when allowDirty is false', async function () {
            const result = await parseConfig({ allowDirty: false });
            assert.deepStrictEqual(result.publish, { publishArgs: [] });
        });
        it('should preserve custom publishArgs without duplicating --allow-dirty', async function () {
            const result = await parseConfig({
                publishArgs: ['--foo', '--allow-dirty'],
            });
            assert.deepStrictEqual(result.publish, {
                publishArgs: ['--foo', '--allow-dirty'],
            });
        });
        it('should append --allow-dirty to custom publishArgs', async function () {
            const result = await parseConfig({ publishArgs: ['--foo'] });
            assert.deepStrictEqual(result.publish, {
                publishArgs: ['--foo', '--allow-dirty'],
            });
        });
    });
    describe('getPublishArgs()', function () {
        it('should prepend publish and filter --verbose', function () {
            const config: NormalizedPluginConfig = {
                cwd: process.cwd(),
                name: 'test',
                prepare: { versionJsonPaths: [] },
                publish: {
                    publishArgs: ['--allow-dirty', '--verbose', '--foo'],
                },
            };
            assert.deepStrictEqual(getPublishArgs(config), [
                'publish',
                '--allow-dirty',
                '--foo',
            ]);
        });
    });
    describe('publish()', function () {
        let originalBinPath: string | undefined;

        beforeEach(function () {
            originalBinPath = process.env.JSR_BIN_PATH;
        });

        afterEach(function () {
            if (originalBinPath === undefined) {
                delete process.env.JSR_BIN_PATH;
            } else {
                process.env.JSR_BIN_PATH = originalBinPath;
            }
        });

        it('should reject on non-zero exit code', async function () {
            process.env.JSR_BIN_PATH = '/usr/bin/false';
            const config: NormalizedPluginConfig = {
                cwd: process.cwd(),
                name: 'test',
                prepare: { versionJsonPaths: [] },
                publish: { publishArgs: ['--allow-dirty'] },
            };
            const context = {
                logger: {
                    error: () => {},
                    log: () => {},
                },
            } as never;

            await assert.rejects(
                jsrPublish(config, context),
                /non-zero exit code/,
            );
        });

        it('should forward cwd and arguments to the jsr binary', async function () {
            const tmpDir = await mkdtemp(
                join(tmpdir(), 'semantic-release-jsr-'),
            );
            try {
                const outPath = join(tmpDir, 'out.txt');
                const fakeBin = join(tmpDir, 'fake-jsr.sh');
                await writeFile(
                    fakeBin,
                    `#!/bin/sh\n{\n  printf 'cwd=%s\\n' "$PWD"\n  for arg in "$@"; do printf 'arg=%s\\n' "$arg"; done\n} > '${outPath}'\n`,
                    'utf8',
                );
                await chmod(fakeBin, 0o755);
                process.env.JSR_BIN_PATH = fakeBin;

                const config: NormalizedPluginConfig = {
                    cwd: tmpDir,
                    name: 'test',
                    prepare: { versionJsonPaths: [] },
                    publish: {
                        publishArgs: ['--allow-dirty', '--verbose'],
                    },
                };
                const context = {
                    logger: {
                        error: () => {},
                        log: () => {},
                    },
                } as never;

                await jsrPublish(config, context);
                const output = await readFile(outPath, 'utf8');
                const resolvedTmpDir = await realpath(tmpDir);
                assert.strictEqual(
                    output,
                    `cwd=${resolvedTmpDir}\narg=publish\narg=--allow-dirty\n`,
                );
            } finally {
                await rm(tmpDir, { force: true, recursive: true });
            }
        });
    });
    describe('generatePublishResponse()', function () {
        it('should work with release', function () {
            const config: NormalizedPluginConfig = {
                cwd: process.cwd(),
                name: '@sebbo2002/ical-generator',
                prepare: {
                    versionJsonPaths: [],
                },
                publish: {
                    publishArgs: [],
                },
            };
            const context: PublishResponseContext = {
                nextRelease: {
                    channel: '',
                    gitHead: '',
                    gitTag: 'v1.2.3',
                    name: 'v1.2.3',
                    notes: '# [1.2.3](…)',
                    type: 'patch',
                    version: '1.2.3',
                },
            };

            const response = generatePublishResponse(config, context);
            assert.deepStrictEqual(response, {
                name: 'JSR.io',
                url: 'https://jsr.io/@sebbo2002/ical-generator@1.2.3',
            });
        });
        it('should work without release', function () {
            const config: NormalizedPluginConfig = {
                cwd: process.cwd(),
                name: '@sebbo2002/ical-generator',
                prepare: {
                    versionJsonPaths: [],
                },
                publish: {
                    publishArgs: [],
                },
            };
            const context: PublishResponseContext = {};

            const response = generatePublishResponse(config, context);
            assert.deepStrictEqual(response, {
                name: 'JSR.io',
                url: 'https://jsr.io/@sebbo2002/ical-generator/versions',
            });
        });
    });
    describe('updateVersionJson()', async function () {
        let tmpDir: string;
        let filePath: string;

        beforeEach(async () => {
            tmpDir = await mkdtemp(join(tmpdir(), 'semantic-release-jsr-'));
            filePath = join(tmpDir, 'package.json');
        });

        afterEach(async () => {
            await rm(tmpDir, { force: true, recursive: true });
        });

        describe('different version', function () {
            it('should update version if they are different', async function () {
                const mockFile = '{ "version": "1.2.3" }';

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(updatedFile, '{ "version": "1.2.4" }');
            });

            it('should update version if they are different (no whitespace)', async function () {
                const mockFile = '{"version":"1.2.3"}';

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(updatedFile, '{"version":"1.2.4"}');
            });

            it('should update version if they are different (mixed whitespace)', async function () {
                const mockFile = '{"version"   :"1.2.3"   }';

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(updatedFile, '{"version"   :"1.2.4"   }');
            });

            it('should update version if they are different (beta version)', async function () {
                const mockFile = '{ "version": "1.2.3-beta.3" }';

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.3-beta.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(
                    updatedFile,
                    '{ "version": "1.2.3-beta.4" }',
                );
            });
        });
        describe('same version', function () {
            it('should skip when version is already up to date', async function () {
                const mockFile = '{ "version": "1.2.3" }';

                await writeFile(filePath, mockFile, 'utf8');

                let matched = false;
                const context = {
                    logger: {
                        log: (msg?: unknown) => {
                            if (typeof msg === 'string') {
                                const match = msg.match(
                                    /Skipped, (.+) is already up to date/,
                                );
                                if (match) {
                                    assert.strictEqual(match[1], filePath);
                                    matched = true;
                                }
                            }
                        },
                    },
                    nextRelease: {
                        version: '1.2.3',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(updatedFile, mockFile);
                assert.ok(matched);
            });
        });

        it('should throw an error if the version could not be replaced', async function () {
            const mockFile = '{}';
            await writeFile(filePath, mockFile, 'utf8');

            const context = {
                logger: {
                    log: () => {},
                },
                nextRelease: {
                    version: '1.2.3',
                },
            } as never;

            await assert.rejects(
                updateVersionJson(filePath, context),
                /Failed to replace version in/,
            );
        });

        describe('top-level version with other "version" keys', function () {
            it('should update the top-level version if a nested version comes after it', async function () {
                const mockFile = `{
  "name": "test",
  "version": "1.2.3",
  "scripts": {
    "version": "changeset version"
  }
}`;

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(
                    updatedFile,
                    `{
  "name": "test",
  "version": "1.2.4",
  "scripts": {
    "version": "changeset version"
  }
}`,
                );
            });

            it('should update the top-level version if a nested version comes before it', async function () {
                const mockFile = `{
  "scripts": {
    "version": "changeset version"
  },
  "version": "1.2.3"
}`;

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(
                    updatedFile,
                    `{
  "scripts": {
    "version": "changeset version"
  },
  "version": "1.2.4"
}`,
                );
            });

            it('should only update the top-level version if multiple nested versions come after it', async function () {
                const mockFile = `{
  "exports": "./mod.ts",
  "version": "1.2.3",
  "devEngines": {
    "runtime": {
      "version": "deno"
    }
  },
  "tasks": {
    "version": "deno task v"
  }
}`;

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(
                    updatedFile,
                    `{
  "exports": "./mod.ts",
  "version": "1.2.4",
  "devEngines": {
    "runtime": {
      "version": "deno"
    }
  },
  "tasks": {
    "version": "deno task v"
  }
}`,
                );
            });

            it('should update the top-level version in a deno.json style file', async function () {
                const mockFile = `{
  "name": "@sebbo2002/test",
  "version": "1.2.3",
  "imports": {
    "ver": "jsr:@x/version"
  },
  "tasks": {
    "version": "echo"
  }
}`;

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(
                    updatedFile,
                    `{
  "name": "@sebbo2002/test",
  "version": "1.2.4",
  "imports": {
    "ver": "jsr:@x/version"
  },
  "tasks": {
    "version": "echo"
  }
}`,
                );
            });

            it('should update the top-level version if a value equals "version" before the key', async function () {
                const mockFile = '{ "foo": "version", "version": "1.2.3" }';

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(
                    updatedFile,
                    '{ "foo": "version", "version": "1.2.4" }',
                );
            });

            it('should update the top-level version if another value contains escaped quotes', async function () {
                const mockFile =
                    '{ "description": "the \\"version\\" field", "version": "1.2.3" }';

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(
                    updatedFile,
                    '{ "description": "the \\"version\\" field", "version": "1.2.4" }',
                );
            });

            it('should reject if there is only a nested version and leave the file untouched', async function () {
                const mockFile = `{
  "scripts": {
    "version": "x"
  }
}`;

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await assert.rejects(
                    updateVersionJson(filePath, context),
                    /Failed to replace version in/,
                );

                const updatedFile = await readFile(filePath, 'utf8');
                assert.strictEqual(updatedFile, mockFile);
            });

            it('should reject if the top-level version is not a string and leave the file untouched', async function () {
                const mockFile = '{ "version": 123 }';

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await assert.rejects(
                    updateVersionJson(filePath, context),
                    /Failed to replace version in/,
                );

                const updatedFile = await readFile(filePath, 'utf8');
                assert.strictEqual(updatedFile, mockFile);
            });

            it('should preserve formatting of a realistic package.json', async function () {
                const mockFile = `{
  "name": "@sebbo2002/semantic-release-jsr",
  "type": "module",
  "version": "1.2.3",
  "scripts": {
    "test": "mocha",
    "version": "npx changeset version"
  }
}`;

                await writeFile(filePath, mockFile, 'utf8');

                const context = {
                    logger: {
                        log: () => {},
                    },
                    nextRelease: {
                        version: '1.2.4',
                    },
                } as never;

                await updateVersionJson(filePath, context);
                const updatedFile = await readFile(filePath, 'utf8');

                assert.strictEqual(
                    updatedFile,
                    `{
  "name": "@sebbo2002/semantic-release-jsr",
  "type": "module",
  "version": "1.2.4",
  "scripts": {
    "test": "mocha",
    "version": "npx changeset version"
  }
}`,
                );
            });
        });
    });
});
