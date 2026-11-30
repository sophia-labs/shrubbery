import { describe, expect, it } from 'vitest'
import {
  resolveOrganismDeploymentConfig,
  selectHostedGraphId,
} from '../deployment-config.js'

describe('Organism deployment config', () => {
  it('keeps the source playground when no gateway is configured', () => {
    expect(resolveOrganismDeploymentConfig({})).toEqual({ mode: 'playground' })
  })

  it('requires a complete Cognito profile and normalizes hosted origins', () => {
    expect(() => resolveOrganismDeploymentConfig({
      VITE_GATEWAY_BASE_URL: 'https://gateway.test',
    })).toThrow('VITE_COGNITO_CLIENT_ID')
    expect(resolveOrganismDeploymentConfig({
      VITE_GATEWAY_BASE_URL: ' https://gateway.test/ ',
      VITE_COGNITO_REGION: 'us-west-1',
      VITE_COGNITO_CLIENT_ID: 'client',
      VITE_COGNITO_USER_POOL_ID: 'pool',
    })).toEqual({
      mode: 'hosted',
      gatewayBaseUrl: 'https://gateway.test',
      cognito: { region: 'us-west-1', clientId: 'client', userPoolId: 'pool' },
    })
  })

  it('signs in on the page\'s own origin under VITE_AUTH=session, and refuses an auth base anywhere else', () => {
    expect(resolveOrganismDeploymentConfig({
      VITE_GATEWAY_BASE_URL: 'https://api.gateway.test/',
      VITE_AUTH: 'session',
    })).toEqual({ mode: 'hosted', gatewayBaseUrl: 'https://api.gateway.test', session: { base: '' } })
    // the sign-in routes are web-host routes of the door: never the API host, never another origin
    for (const base of ['https://api.gateway.test', 'https://elsewhere.test']) {
      expect(() => resolveOrganismDeploymentConfig({
        VITE_GATEWAY_BASE_URL: 'https://api.gateway.test',
        VITE_AUTH: 'session',
        VITE_AUTH_BASE_URL: base,
      })).toThrow('VITE_AUTH_BASE_URL is not supported')
    }
  })

  it('selects an explicit accessible graph, then a running graph, then any graph', () => {
    const graphs = [
      { graphId: 'stopped', title: 'Stopped', role: 'owner' as const, cellState: 'stopped' as const },
      { graphId: 'running', title: 'Running', role: 'editor' as const, cellState: 'running' as const },
    ]
    expect(selectHostedGraphId(new URL('https://app.test/?graph=stopped'), graphs)).toBe('stopped')
    expect(selectHostedGraphId(new URL('https://app.test/'), graphs)).toBe('running')
    expect(selectHostedGraphId(new URL('https://app.test/'), [graphs[0]])).toBe('stopped')
    expect(selectHostedGraphId(new URL('https://app.test/'), [])).toBeNull()
    expect(() => selectHostedGraphId(new URL('https://app.test/?graph=missing'), graphs)).toThrow(
      'not available',
    )
  })
})
