import type {
    PrepareContext,
    PublishContext,
    VerifyConditionsContext,
} from 'semantic-release';

import type { PluginConfig, PublishResponse } from './types.ts';

import {
    generatePublishResponse,
    parseConfig,
    publish as publishUtil,
    updateVersionJson,
} from './utils.ts';

export async function fail(): Promise<void> {}

export async function prepare(
    pluginConfig: PluginConfig,
    context: PrepareContext,
): Promise<void> {
    const config = await parseConfig(pluginConfig, context);

    for (const file of config.prepare.versionJsonPaths) {
        await updateVersionJson(file, context);
    }
}

export async function publish(
    pluginConfig: PluginConfig,
    context: PublishContext,
): Promise<boolean | PublishResponse> {
    const config = await parseConfig(pluginConfig, context);
    await publishUtil(config, context);
    return generatePublishResponse(config, context);
}

export async function success(): Promise<void> {}

export async function verifyConditions(
    pluginConfig: PluginConfig,
    context: VerifyConditionsContext,
): Promise<void> {
    const config = await parseConfig(pluginConfig, context);
    context.logger.info('Run jsr publish --dry-run to verify configuration');

    await publishUtil(
        {
            ...config,
            publish: {
                ...config.publish,
                publishArgs: [...config.publish.publishArgs, '--dry-run'],
            },
        },
        context,
    );
}
