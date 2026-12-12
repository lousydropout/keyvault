# Keyvault Memory Bank

This directory contains structured knowledge about the Keyvault codebase, organized for easy reference and maintenance.

## Structure

- `architecture/` - System architecture and design decisions
- `components/` - Component-specific documentation
- `security/` - Security considerations and practices
- `api/` - API contracts and interfaces
- `workflows/` - Key workflows and processes
- `issues/` - Known issues and technical debt
- `decisions/` - Architecture Decision Records (ADRs)

## Purpose

The memory bank serves as a centralized knowledge repository for:
- Understanding system architecture
- Tracking design decisions
- Documenting security practices
- Maintaining codebase knowledge
- Onboarding new developers

## Usage

The current accepted direction is [ADR-004: encrypted remote staging](decisions/adr-004-encrypted-remote-staging.md). Start with the [test-first implementation plan](../docs/plans/2026-12-12-remote-staging.md); older architecture and lifecycle descriptions document legacy behavior and are not guarantees of safe replication.

When making significant changes or additions to the codebase, consider updating relevant memory bank entries to keep documentation in sync with the code.

