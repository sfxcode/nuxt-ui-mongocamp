import { useMongocampClientApi } from '#imports'
import type { JobConfig, JobInformation } from '@sfxcode/nuxt-mongocamp-server'
import { ignoringNotFound } from '../utils/serverError'

export function useMongocampJobs() {
  const { jobApi } = useMongocampClientApi()

  async function listJobs(): Promise<JobInformation[]> {
    return jobApi.jobsList()
  }

  async function listPossibleJobs(): Promise<string[]> {
    return jobApi.possibleJobsList()
  }

  async function registerJob(jobConfig: JobConfig): Promise<JobInformation> {
    return jobApi.registerJob({ jobConfig })
  }

  async function updateJob(jobGroup: string, jobName: string, jobConfig: JobConfig): Promise<JobInformation> {
    return jobApi.updateJob({ jobGroup, jobName, jobConfig })
  }

  async function executeJob(jobGroup: string, jobName: string): Promise<boolean> {
    const result = await jobApi.executeJob({ jobGroup, jobName })
    return result.value
  }

  // a job that is already gone (server 2.0: 404) counts as deleted
  async function deleteJob(jobGroup: string, jobName: string): Promise<boolean> {
    const result = await ignoringNotFound(() => jobApi.deleteJob({ jobGroup, jobName }))
    return result ? result.value : true
  }

  return { listJobs, listPossibleJobs, registerJob, updateJob, executeJob, deleteJob }
}
