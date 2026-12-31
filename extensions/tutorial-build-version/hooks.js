'use strict';

const { randomUUID } = require('crypto');

// Written once into the package by both the Creator GUI and command-line builder.
exports.throwError = true;
exports.onBeforeCompressSettings = (_options, result) => {
    result.settings.cookingLab = { buildId: randomUUID() };
};
